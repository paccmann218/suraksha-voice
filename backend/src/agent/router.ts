import { checkinAgent } from "../care/checkinAgent.js";
import { checkinSession } from "../care/checkinSession.js";
import { getLlm, LlmNotConfigured } from "../llm/index.js";
import { callContact, messageContact } from "../services/calls.js";
import { detectLanguageFromText, pick } from "../services/language.js";
import { sosOrchestrator } from "../sos/orchestrator.js";
import { basicIntent, matchPhoneField, matchSurfaceAction } from "./basic.js";
import { runNavigator } from "./navigator.js";
import { detectDistress } from "./safety.js";
import { type AgentReply, type Effect, type Surface, type UiAction, validateUiAction } from "./surface.js";

export interface AgentTurnInput {
  text: string;
  source: "wispr_api" | "wispr_dictation" | "typed" | "watch";
  detected_language?: string | null;
  surface: Surface;
  conversation: Array<{ role: "user" | "assistant"; content: string }>;
}

/** Every assistant line the SOS session produced since `from` (a transcript index). */
function aiLinesSince(from: number): string {
  return sosOrchestrator
    .getSession()
    .transcript.slice(from)
    .filter((t) => t.speaker === "ai")
    .map((t) => t.text)
    .join(" ");
}

/**
 * One utterance → one reply. Order:
 *   1. safety floor (distress words always open SOS)
 *   2. an open SOS alert, when she's on the SOS page or the watch
 *   3. the check-in form, when she's on /checkin
 *   4. the navigator (AI) — or basic keyword commands with no AI key
 * The model proposes; this code validates every action against the page.
 */
export async function agentTurn(input: AgentTurnInput): Promise<AgentReply> {
  const text = input.text.trim();
  const language = detectLanguageFromText(text, input.detected_language);
  // The static site sends "/checkin/"; compare routes without the trailing slash.
  const surface = { ...input.surface, route: input.surface.route.length > 1 ? input.surface.route.replace(/\/+$/, "") || "/" : input.surface.route };
  const reply = (r: Omit<AgentReply, "language" | "speak">, speak = true): AgentReply => ({ language, speak, ...r });

  // 1. Safety floor
  const distress = detectDistress(text);
  if (distress && !sosOrchestrator.isActive()) {
    const session = await sosOrchestrator.handleTrigger("voice_distress", text);
    return reply({
      say: aiLinesSince(0),
      ui_actions: [{ type: "navigate", route: "/sos" }],
      effects: [{ type: "sos_started", session_id: session.session_id }],
      handled_by: "safety",
    }, surface.route !== "/sos");
  }

  // 2. Open SOS alert
  if (sosOrchestrator.isActive() && (surface.route === "/sos" || input.source === "watch")) {
    const from = sosOrchestrator.getSession().transcript.length;
    await sosOrchestrator.handlePatientText(text, language);
    return reply({ say: aiLinesSince(from), ui_actions: [], effects: [], handled_by: "sos" }, surface.route !== "/sos");
  }

  // 3. Check-in form
  if (surface.route === "/checkin") {
    const nav = basicIntent(text);
    if (nav?.kind === "navigate" && nav.route !== "/checkin") {
      return reply({ say: "", ui_actions: [{ type: "navigate", route: nav.route }], effects: [], handled_by: "basic" });
    }
    const wasActive = checkinSession.isActive();
    const out = await checkinAgent.handle(text, { language, source: input.source === "wispr_dictation" ? "dictation" : input.source === "typed" ? "tap" : "voice" });
    const effects: Effect[] = [];
    if (!wasActive) effects.push({ type: "checkin_started" });
    if (out.changed.length) effects.push({ type: "checkin_updated", changed: out.changed });
    if (out.submitted) effects.push({ type: "checkin_submitted", risk: out.submitted.risk });
    return reply({
      say: out.say,
      ui_actions: [],
      effects,
      handled_by: "checkin",
      notice: out.ai ? undefined : "Basic mode (no AI key): understands common Hindi / English answers.",
    }, false);
  }

  // 4. Navigator
  if (getLlm()) {
    try {
      const out = await runNavigator(text, surface, input.conversation);
      return reply(await executeNavigator(out, surface, text));
    } catch (err) {
      if (!(err instanceof LlmNotConfigured)) console.error("[agent] navigator failed:", (err as Error).message);
    }
  }
  return reply(await basicReply(text, language, surface));
}

async function executeNavigator(
  out: Awaited<ReturnType<typeof runNavigator>>,
  surface: Surface,
  text: string
): Promise<Omit<AgentReply, "language" | "speak">> {
  const ui: UiAction[] = [];
  const effects: Effect[] = [];
  for (const a of out.actions) {
    switch (a.type) {
      case "navigate":
      case "set_field":
      case "click": {
        const candidate: UiAction | null =
          a.type === "navigate" && a.route
            ? { type: "navigate", route: a.route }
            : a.type === "click" && a.action_id
              ? { type: "click", id: a.action_id }
              : a.type === "set_field" && a.field_id && a.value !== null
                ? { type: "set_field", id: a.field_id, value: a.value }
                : null;
        const valid = candidate ? validateUiAction(candidate, surface) : null;
        if (valid) ui.push(valid);
        else console.warn("[agent] dropped invalid action:", JSON.stringify(a));
        break;
      }
      case "start_checkin":
        checkinAgent.open();
        effects.push({ type: "checkin_started" });
        ui.push({ type: "navigate", route: "/checkin" });
        break;
      case "trigger_sos": {
        const s = await sosOrchestrator.handleTrigger("voice_distress", text);
        effects.push({ type: "sos_started", session_id: s.session_id });
        ui.push({ type: "navigate", route: "/sos" });
        return { say: aiLinesSince(0), ui_actions: ui, effects, handled_by: "safety" };
      }
      case "call_contact":
        if (a.contact_id) {
          const r = await callContact(a.contact_id, "bridge").catch((e: Error) => ({ ok: false, simulated: false, contact_id: a.contact_id!, contact_name: a.contact_id!, detail: e.message }));
          effects.push({ type: "call", ...r });
        }
        break;
      case "message_contact":
        if (a.contact_id && a.text) {
          const r = await messageContact(a.contact_id, a.text).catch((e: Error) => ({ ok: false, simulated: false, contact_id: a.contact_id!, contact_name: a.contact_id!, detail: e.message }));
          effects.push({ type: "message", ...r });
        }
        break;
    }
  }
  return { say: out.say, ui_actions: ui, effects, handled_by: "navigator" };
}

async function basicReply(text: string, language: string, surface: Surface): Promise<Omit<AgentReply, "language" | "speak">> {
  const intent = basicIntent(text);
  const notice = getLlm() ? undefined : "Basic mode (no AI key): page buttons, phone numbers, navigation, calls and SOS by voice.";

  // On-page control without an AI key: spoken phone numbers fill contact fields,
  // and spoken words press the matching button ("read the report", "save", "simulate a fall").
  const ui: UiAction[] = [];
  const phone = matchPhoneField(text, surface);
  if (phone) ui.push(phone);
  if (intent?.kind !== "call") {
    const click = matchSurfaceAction(text, surface);
    if (click) ui.push(click);
  }
  if (ui.length) {
    const say = phone
      ? pick(language, { hi: `नंबर भर दिया: ${(phone as { value: string }).value}।`, en: `Filled in ${(phone as { value: string }).value}.` })
      : pick(language, { hi: "ठीक है।", en: "Okay." });
    return { say, ui_actions: ui.map((a) => validateUiAction(a, surface)).filter((a): a is UiAction => a !== null), effects: [], handled_by: "basic", notice };
  }

  if (intent?.kind === "navigate") {
    return { say: pick(language, { hi: "ठीक है, खोल रही हूँ।", en: "Okay, opening it." }), ui_actions: [{ type: "navigate", route: intent.route }], effects: [], handled_by: "basic", notice };
  }
  if (intent?.kind === "start_checkin") {
    checkinAgent.open();
    return { say: "", ui_actions: [{ type: "navigate", route: "/checkin" }], effects: [{ type: "checkin_started" }], handled_by: "basic", notice };
  }
  if (intent?.kind === "call") {
    const r = await callContact(intent.contact.id, "bridge");
    const say = r.simulated
      ? pick(language, { hi: `${r.contact_name} को कॉल (सिम्युलेटेड — ${r.detail})।`, en: `Calling ${r.contact_name} (simulated — ${r.detail}).` })
      : r.ok
        ? pick(language, { hi: `${r.contact_name} को फ़ोन लगा रही हूँ।`, en: `Calling ${r.contact_name} now.` })
        : pick(language, { hi: `${r.contact_name} को फ़ोन नहीं लग पाया।`, en: `I couldn't call ${r.contact_name}: ${r.detail}.` });
    return { say, ui_actions: [], effects: [{ type: "call", ...r }], handled_by: "basic", notice };
  }
  if (getLlm()) {
    return {
      say: pick(language, { hi: "माफ़ कीजिए, अभी नहीं हो पाया। फिर से बोलिए।", en: "Sorry, I couldn't do that just now. Please say it again." }),
      ui_actions: [],
      effects: [],
      handled_by: "basic",
    };
  }
  return {
    say: pick(language, {
      hi: "AI की चाबी सेट नहीं है। मैं पेज खोल सकती हूँ, चेक-इन शुरू कर सकती हूँ, परिवार को फ़ोन कर सकती हूँ, या मदद बुला सकती हूँ।",
      en: "The AI key isn't set. I can still open pages, start the check-in, call family, or get help.",
    }),
    ui_actions: [],
    effects: [],
    handled_by: "basic",
    notice,
  };
}
