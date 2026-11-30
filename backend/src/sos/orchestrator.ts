import { z } from "zod";
import { detectDistress, soundsOkay } from "../agent/safety.js";
import { config, webOrigin } from "../config.js";
import { householdStore } from "../household/store.js";
import { generateJson, getLlm } from "../llm/index.js";
import { buildChain, escalationService, type HopEvent, type HopScript } from "../services/escalation.js";
import { detectLanguageFromText, pick } from "../services/language.js";
import { severityRequiresEscalation } from "../state/machine.js";
import { sessionStore } from "../state/sessionStore.js";
import type { ConversationTurn, EscalationHop, SessionEvent, Severity, TriggerType } from "../types.js";
import { sosWisprContext } from "../voice/context.js";
import { transcribe } from "../voice/wispr.js";

const TriageSchema = z.object({
  say: z.string().describe("What to say to her next: one or two short, calm sentences in her language."),
  severity: z.enum(["low", "medium", "high"]),
  reasoning: z.string().describe("One line: why this severity."),
  condition: z.string().describe("Short clinical description for the person who goes to her."),
  symptoms: z.array(z.string()),
  recommended_action: z.string(),
  escalate: z.boolean().describe("true when someone must go to her now."),
  resolved: z.boolean().describe("true only when she is clearly fine and the alert can be closed."),
});

type Broadcast = (session: SessionEvent, reason: string) => void;
type Delta = (turn: ConversationTurn) => void;

function firstName(hop: EscalationHop | null | undefined): string {
  return hop?.contact_name.split(" ")[0] ?? "";
}

/**
 * SOS / fall orchestrator. Asks her first; escalates on silence after a fall,
 * on the Help button, on distress words, or when the triage says so. What she
 * hears about help is generated from the real escalation state, never assumed.
 */
export class SosOrchestrator {
  private broadcast: Broadcast = () => {};
  private onDelta: Delta = () => {};
  private queue: Promise<unknown> = Promise.resolve();
  private deadlineTimer: NodeJS.Timeout | null = null;
  private checkinTimer: NodeJS.Timeout | null = null;
  private checkinsDone = 0;
  private lang = "en-IN";
  private patientTurns = 0;

  wire(opts: { broadcast: Broadcast; onTranscriptDelta: Delta }): void {
    this.broadcast = opts.broadcast;
    this.onDelta = opts.onTranscriptDelta;
    sessionStore.subscribe((s, r) => this.broadcast(s, r));
  }

  getSession(): SessionEvent {
    return sessionStore.get();
  }

  isActive(): boolean {
    return sessionStore.isActive();
  }

  /** Serialise all SOS work so turns never interleave. */
  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private profileLang(): string {
    return householdStore.profile().language || "en-IN";
  }

  private she(fem: string, masc: string): string {
    return householdStore.profile().gender === "male" ? masc : fem;
  }

  private emitAi(text: string): void {
    const turn: ConversationTurn = { speaker: "ai", text, timestamp: new Date().toISOString(), language: this.lang };
    sessionStore.appendTurn(turn);
    this.onDelta(turn);
  }

  handleTrigger(trigger: TriggerType, utterance?: string): Promise<SessionEvent> {
    return this.run(async () => {
      this.clearTimers();
      escalationService.stop();
      this.checkinsDone = 0;
      this.patientTurns = 0;
      this.lang = utterance ? detectLanguageFromText(utterance) : this.profileLang();
      const p = householdStore.profile();
      sessionStore.startFromTrigger(trigger);
      const family = householdStore.contacts().find((c) => c.role === "family");
      const first = family?.name ?? pick(this.lang, { hi: "आपके परिवार", en: "your family" });

      if (trigger === "fall_detected" || trigger === "simulated_fall") {
        this.emitAi(
          pick(this.lang, {
            hi: `${p.name} जी, लगता है आप ${this.she("गिर गई हैं", "गिर गए हैं")}। क्या आप ठीक हैं? क्या आप ${this.she("उठ पा रही हैं", "उठ पा रहे हैं")}?`,
            en: `${p.name}, it looks like you may have fallen. Are you okay? Can you get up?`,
          })
        );
        sessionStore.transition("triaging", "asking her first");
        this.startNoResponseTimer();
        return sessionStore.get();
      }

      if (trigger === "manual_tap") {
        sessionStore.transition("triaging", "help button");
        this.emitAi(
          pick(this.lang, {
            hi: `आपने मदद का बटन दबाया। मैं ${first} को बुला रही हूँ, और आपके साथ हूँ।`,
            en: `You pressed Help. I'm getting ${first} for you, and I'm staying right here with you.`,
          })
        );
        this.beginEscalation("high", "Pressed the Help button", [], "Go to her now and check on her", "help button");
        return sessionStore.get();
      }

      // voice_distress: she said something alarming to the agent
      sessionStore.transition("triaging", "distress words");
      if (utterance) this.appendPatient(utterance);
      const match = utterance ? detectDistress(utterance) : null;
      this.emitAi(
        pick(this.lang, {
          hi: "मैंने सुन लिया। मैं अभी मदद बुला रही हूँ। आप हिलिए मत, मैं यहीं हूँ।",
          en: "I heard you. I'm getting help right now. Try not to move — I'm right here.",
        })
      );
      this.beginEscalation(
        "high",
        match ? `Said: "${match.phrase}"` : "Distress words to the voice agent",
        utterance ? [utterance.slice(0, 120)] : [],
        "Go to her now; call 112 if she is unresponsive",
        match?.reason ?? "distress words"
      );
      return sessionStore.get();
    });
  }

  async handlePatientAudio(audioBase64: string): Promise<SessionEvent> {
    if (!this.isActive()) throw new Error("No active alert. Press Help or simulate a fall first.");
    // Watch audio → Wispr Flow, with the emergency conversation as context
    const t = await transcribe(audioBase64, sosWisprContext("spoken to the watch"));
    if (!t.text) throw new Error("Didn't catch that — please try again.");
    return this.handlePatientText(t.text, t.detected_language ?? undefined);
  }

  private appendPatient(text: string): void {
    this.patientTurns++;
    const turn: ConversationTurn = { speaker: "patient", text, timestamp: new Date().toISOString(), language: this.lang };
    sessionStore.appendTurn(turn);
    this.onDelta(turn);
  }

  handlePatientText(text: string, language?: string): Promise<SessionEvent> {
    return this.run(async () => {
      const trimmed = text.trim();
      if (!trimmed) return sessionStore.get();
      if (!this.isActive()) throw new Error("No active alert. Press Help or simulate a fall first.");
      this.lang = detectLanguageFromText(trimmed, language);
      this.clearDeadline();
      this.appendPatient(trimmed);

      const s = sessionStore.get();
      const escalated = s.state === "escalating" || s.state === "awaiting_handover" || s.state === "handoff_generated";
      const distress = detectDistress(trimmed);

      if (!escalated && distress) {
        this.emitAi(pick(this.lang, { hi: "ठीक है, मैं अभी मदद बुला रही हूँ। मैं आपके साथ हूँ।", en: "Okay. I'm getting help right now. I'm with you." }));
        this.beginEscalation("high", `Said: "${distress.phrase}"`, [trimmed.slice(0, 120)], "Go to her now", distress.reason);
        return sessionStore.get();
      }

      if (!getLlm()) {
        this.deterministicTurn(trimmed, escalated);
        return sessionStore.get();
      }

      try {
        const out = await generateJson({
          label: "sos-triage",
          schema: TriageSchema,
          system: this.systemPrompt(escalated),
          messages: [{ role: "user", content: this.turnContext(trimmed) }],
        });
        this.applyTriage(out, trimmed, escalated);
      } catch (err) {
        console.error("[sos] triage failed:", (err as Error).message);
        this.deterministicTurn(trimmed, escalated);
      }
      return sessionStore.get();
    });
  }

  /** No AI key: okay → close, anything else → get help (safety first). */
  private deterministicTurn(text: string, escalated: boolean): void {
    if (escalated) {
      this.emitAi(this.statusLine() ?? pick(this.lang, { hi: "मैं यहीं हूँ। मदद आ रही है।", en: "I'm right here. Help is being arranged." }));
      return;
    }
    if (soundsOkay(text)) {
      sessionStore.setSeverity("low", "she said she is okay");
      this.emitAi(pick(this.lang, { hi: "अच्छा लगा सुनकर। ज़रूरत हो तो मदद का बटन दबाइए।", en: "I'm glad you're okay. Press Help any time you need me." }));
      sessionStore.transition("resolved", "she is okay");
      this.clearTimers();
      return;
    }
    this.emitAi(pick(this.lang, { hi: "मैं किसी को बुला रही हूँ ताकि कोई आपके पास आ सके।", en: "I'm going to get someone to come and check on you." }));
    this.beginEscalation("medium", "Not clearly okay after the alert", [text.slice(0, 120)], "Go and check on her", "unclear answer");
  }

  private applyTriage(out: z.infer<typeof TriageSchema>, text: string, escalated: boolean): void {
    sessionStore.setSeverity(out.severity, out.reasoning);
    if (escalated) {
      const status = this.statusLine();
      this.emitAi(status && !out.say.includes(status) ? `${out.say} ${status}` : out.say);
      return;
    }
    const mustEscalate =
      out.escalate || out.severity === "high" || (severityRequiresEscalation(out.severity) && this.patientTurns >= 2);
    this.emitAi(out.say);
    if (mustEscalate) {
      this.beginEscalation(out.severity === "low" ? "medium" : out.severity, out.condition, out.symptoms.length ? out.symptoms : [text.slice(0, 120)], out.recommended_action, out.reasoning);
      return;
    }
    if (out.resolved && out.severity === "low") {
      sessionStore.transition("resolved", "she is okay");
      this.clearTimers();
      return;
    }
    if (out.severity === "low" && sessionStore.get().state === "triaging") {
      sessionStore.transition("reassuring", "reassuring");
    }
  }

  private systemPrompt(escalated: boolean): string {
    const p = householdStore.profile();
    return [
      `You are Suraksha, a calm, warm voice assistant on ${p.full_name}'s watch and tablet. She is ${p.age}, lives at ${p.address}.`,
      `Conditions: ${p.conditions.join(", ") || "none recorded"}. Medicines: ${p.medications.map((m) => `${m.name} at ${m.time}`).join(", ") || "none"}.`,
      "An alert is open (possible fall, help button, or worrying words). This is a live spoken conversation.",
      escalated
        ? "Family have ALREADY been contacted by the system. Stay with her: reassure, keep her still and talking, ask how she feels. Never promise who is coming or when — the system adds that sentence itself."
        : "Triage: ask ONE short question at a time (Are you hurt? Can you get up? Any chest pain or trouble breathing? Did you hit your head?). Decide severity: low = she is fine and can get up; medium = hurt but stable; high = can't get up, head injury, chest pain, breathing trouble, confusion, bleeding.",
      "Set escalate=true when someone must go to her now. Never say you have called or messaged anyone — the system does that and tells her itself.",
      "Reply in the language she used (Hindi in Devanagari if she speaks Hindi or Hinglish, otherwise simple Indian English). At most two short sentences. Never clinical, never alarmed.",
    ].join("\n");
  }

  private turnContext(text: string): string {
    const s = sessionStore.get();
    const recent = s.transcript.slice(-8).map((t) => `${t.speaker === "ai" ? "Suraksha" : "Her"}: ${t.text}`).join("\n");
    return `Alert trigger: ${s.trigger_type ?? "unknown"}. Current state: ${s.state}.\nConversation so far:\n${recent}\n\nShe just said: "${text}"`;
  }

  private beginEscalation(severity: Severity, condition: string, symptoms: string[], action: string, reason: string): void {
    if (escalationService.isRunning()) return;
    sessionStore.setSeverity(severity, reason);
    sessionStore.setHandoff(sessionStore.buildHandoff({ condition, symptoms, recommended_action: action, severity }));
    sessionStore.advanceTo("escalating");
    const contacts = householdStore.contacts();
    escalationService.start(buildChain(contacts), {
      onEvent: (e) => this.onHopEvent(e),
      scriptFor: (hop) => this.scriptFor(hop),
    });
    sessionStore.advanceTo("awaiting_handover");
    this.scheduleCheckin();
  }

  private scriptFor(hop: EscalationHop): HopScript {
    const s = sessionStore.get();
    const p = householdStore.profile();
    const h = s.handoff;
    const lang = p.language;
    const link = `${webOrigin()}/family?s=${s.session_id}&c=${encodeURIComponent(hop.contact_id)}`;
    const call = pick(lang, {
      hi: `${hop.contact_name} जी, यह सुरक्षा से आपातकालीन कॉल है। ${p.full_name} को अभी मदद चाहिए। ${h?.condition ?? ""}। पता: ${p.address}।`,
      en: `${hop.contact_name}, this is an emergency call from Suraksha. ${p.full_name}, age ${p.age}, needs help now. ${h?.condition ?? ""}. Address: ${p.address}.`,
    });
    const message = [
      `SURAKSHA ALERT for ${hop.contact_name}`,
      `${p.full_name}, ${p.age} — ${h?.condition ?? "needs help"}`,
      `Where: ${p.address}`,
      h?.symptoms?.length ? `What we know: ${h.symptoms.join("; ")}` : "",
      `Medicines: ${p.medications.map((m) => m.name).join(", ")}`,
      `Open: ${link}`,
      "Reply YES if you are going, NO if you can't.",
    ].filter(Boolean).join("\n");
    return { call, message, lang };
  }

  /** Speak the real chain state to her. */
  private onHopEvent(e: HopEvent): void {
    const chain = sessionStore.get().escalation_chain;
    if (e.kind === "notified" && e.hop) {
      const prev = chain.slice(0, e.index).reverse().find((h) => h.status === "timed_out" || h.status === "failed");
      this.emitAi(
        prev
          ? pick(this.lang, { hi: `${firstName(prev)} ने जवाब नहीं दिया, इसलिए मैं ${e.hop.contact_name} को बुला रही हूँ।`, en: `${firstName(prev)} didn't answer, so I'm calling ${e.hop.contact_name} now.` })
          : pick(this.lang, { hi: `मैं ${e.hop.contact_name} को बुला रही हूँ।`, en: `I'm calling ${e.hop.contact_name} now.` })
      );
    } else if (e.kind === "acknowledged" && e.hop) {
      this.emitAi(
        pick(this.lang, {
          hi: `${e.hop.contact_name} आपके पास आ रहे हैं। जब तक वो पहुँचते हैं, मैं आपके साथ हूँ।`,
          en: `${e.hop.contact_name} is on the way to you. I'm staying with you until they arrive.`,
        })
      );
      this.checkinsDone = 0;
      this.scheduleCheckin();
    } else if (e.kind === "exhausted") {
      this.emitAi(
        pick(this.lang, {
          hi: "मैं अभी किसी से बात नहीं कर पाई। हो सके तो 112 पर फ़ोन कीजिए। मैं आपके साथ हूँ।",
          en: "I couldn't reach anyone yet. If you can, call 112. I'm still here with you.",
        })
      );
    }
  }

  /** Current help status in one sentence, built from the chain. */
  private statusLine(): string | null {
    const chain = sessionStore.get().escalation_chain;
    const coming = chain.find((h) => h.status === "acknowledged");
    if (coming) return pick(this.lang, { hi: `${coming.contact_name} आ रहे हैं।`, en: `${coming.contact_name} is on the way.` });
    const asking = chain.find((h) => h.status === "notified");
    if (asking) return pick(this.lang, { hi: `मैं ${asking.contact_name} से संपर्क कर रही हूँ।`, en: `I'm still trying ${asking.contact_name}.` });
    return null;
  }

  private startNoResponseTimer(): void {
    this.clearDeadline();
    const deadline = new Date(Date.now() + config.fallNoResponseMs);
    sessionStore.setNoResponseDeadline(deadline.toISOString());
    this.deadlineTimer = setTimeout(() => {
      void this.run(async () => {
        this.deadlineTimer = null;
        sessionStore.setNoResponseDeadline(null);
        if (!this.isActive() || this.patientTurns > 0) return;
        const secs = Math.round(config.fallNoResponseMs / 1000);
        this.emitAi(
          pick(this.lang, {
            hi: "आपने जवाब नहीं दिया, इसलिए मैं मदद बुला रही हूँ। मैं यहीं हूँ।",
            en: "You haven't answered, so I'm getting help now. I'm right here.",
          })
        );
        this.beginEscalation("high", `Possible fall — no response for ${secs} seconds`, ["no response to voice check"], "Go to her now; call 112 if she is unresponsive", "no response after fall");
      });
    }, config.fallNoResponseMs);
  }

  private scheduleCheckin(): void {
    if (this.checkinTimer) clearTimeout(this.checkinTimer);
    if (this.checkinsDone >= config.sosMaxCheckins) return;
    this.checkinTimer = setTimeout(() => {
      void this.run(async () => {
        this.checkinTimer = null;
        if (sessionStore.get().state !== "awaiting_handover") return;
        this.checkinsDone++;
        const status = this.statusLine() ?? "";
        this.emitAi(pick(this.lang, { hi: `आप मेरे साथ हैं? ${status}`, en: `Are you still with me? ${status}` }).trim());
        this.scheduleCheckin();
      });
    }, config.sosCheckinIntervalMs);
  }

  handleFamilyOnMyWay(contactId?: string, via = "web"): Promise<SessionEvent> {
    return this.run(async () => {
      if (!this.isActive()) throw new Error("There is no active alert.");
      const index = escalationService.indexForContact(contactId);
      if (index < 0) throw new Error("That contact is not part of this alert.");
      // Acknowledge even before the chain reached them (they saw the link first)
      escalationService.acknowledge(index, via);
      sessionStore.advanceTo("awaiting_handover");
      return sessionStore.get();
    });
  }

  confirmArrival(): Promise<SessionEvent> {
    return this.run(async () => {
      if (!this.isActive()) throw new Error("There is no active alert.");
      this.clearTimers();
      escalationService.stop();
      const coming = sessionStore.get().escalation_chain.find((h) => h.status === "acknowledged");
      this.emitAi(
        pick(this.lang, {
          hi: `${coming ? `${coming.contact_name} आ गए हैं।` : "कोई आ गया है।"} मुझे खुशी है कि आप सुरक्षित हैं।`,
          en: `${coming ? `${coming.contact_name} is here now.` : "Someone is with you now."} I'm glad you're safe.`,
        })
      );
      sessionStore.transition("resolved", "help arrived");
      return sessionStore.get();
    });
  }

  reset(): SessionEvent {
    this.clearTimers();
    escalationService.stop();
    this.patientTurns = 0;
    this.checkinsDone = 0;
    return sessionStore.reset();
  }

  private clearDeadline(): void {
    if (this.deadlineTimer) {
      clearTimeout(this.deadlineTimer);
      this.deadlineTimer = null;
      if (sessionStore.get().no_response_deadline) sessionStore.setNoResponseDeadline(null);
    }
  }

  private clearTimers(): void {
    this.clearDeadline();
    if (this.checkinTimer) clearTimeout(this.checkinTimer);
    this.checkinTimer = null;
  }
}

export const sosOrchestrator = new SosOrchestrator();
