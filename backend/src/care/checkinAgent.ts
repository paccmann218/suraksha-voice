import { z } from "zod";
import { householdStore } from "../household/store.js";
import type { CareTurn, Channel, CheckInRecord, FieldValue } from "../household/types.js";
import { generateJson, getLlm } from "../llm/index.js";
import { detectLanguageFromText, pick, speechLang } from "../services/language.js";
import { parseBasic } from "./basicCheckin.js";
import { checkinSession } from "./checkinSession.js";
import { missingRequired, optionLabel, type FormField } from "./form.js";
import { notifyCheckin } from "./notify.js";
import type { Provenance } from "./types.js";

const TurnSchema = z.object({
  say: z.string().describe("What to say next, in her language: at most two short sentences."),
  updates: z
    .array(
      z.object({
        field_id: z.string(),
        value: z.string().describe("An option value for choice fields, digits for numbers, her words for text."),
      })
    )
    .describe("Answers she gave in this utterance (including corrections). Empty if none."),
  confirmed_submit: z.boolean().describe("true only if the summary was read back and she said yes / haan / save it."),
});

type Emit = (turn: CareTurn) => void;

export interface CheckinTurnResult {
  say: string;
  changed: string[];
  submitted: CheckInRecord | null;
  ai: boolean;
}

function fieldLine(f: FormField, v: FieldValue): string {
  const opts = f.options ? ` options=[${f.options.map((o) => o.value).join("|")}]` : f.type === "number" ? ` number ${f.min}-${f.max}${f.unit ? ` ${f.unit}` : ""}` : " free text";
  const cur = v === null || v === undefined ? "UNANSWERED" : JSON.stringify(v);
  return `- ${f.id} (${f.label}${f.hint ? `, ${f.hint}` : ""}${f.required ? ", required" : ", optional"})${opts}: ${cur}`;
}

/** Memory callback from her most recent check-in (real or simulated), never invented. */
function memoryCallback(lang: string): string {
  const last = householdStore.checkins().at(-1);
  if (!last) return "";
  if (last.values.dizziness === "mild" || last.values.dizziness === "severe") {
    return pick(lang, { hi: "पिछली बार आपको चक्कर आ रहे थे — आज कैसा है?", en: "Last time you felt dizzy — how is it today?" });
  }
  const missedPm = Object.entries(last.values).some(([k, v]) => k.startsWith("dose_") && v === "missed");
  if (missedPm) return pick(lang, { hi: "पिछली बार एक दवाई छूट गई थी, आज ध्यान रखेंगे।", en: "A tablet was missed last time, so let's keep an eye on it today." });
  return "";
}

function question(f: FormField, lang: string): string {
  const hi = speechLang(lang) === "hi";
  if (f.group === "medicines") {
    const med = householdStore.profile().medications.find((m) => m.id === f.med_id);
    return hi ? `${med?.time ?? ""} वाली ${med?.name ?? "दवाई"} ली?` : `Did you take your ${med?.name ?? "medicine"} (${med?.time ?? ""})?`;
  }
  const qs: Record<string, { hi: string; en: string }> = {
    dizziness: { hi: "चक्कर आ रहे हैं?", en: "Any dizziness today?" },
    chest_pain: { hi: "सीने में कोई दर्द या दबाव?", en: "Any chest pain or pressure?" },
    breathlessness: { hi: "साँस फूल रही है?", en: "Any trouble breathing?" },
    pain: { hi: "कहीं और दर्द है?", en: "Any other pain?" },
    fever: { hi: "बुखार या ठंड लग रही है?", en: "Any fever or chills?" },
    wound: { hi: "घाव कैसा दिख रहा है?", en: "How does the wound look?" },
    sleep: { hi: "रात को नींद कैसी आई?", en: "How did you sleep last night?" },
    meals: { hi: "आज खाना ठीक से खाया?", en: "Have you eaten properly today?" },
  };
  return pick(lang, qs[f.id] ?? { hi: `${f.label_hi}?`, en: `${f.label}?` });
}

export class CheckinAgent {
  private emit: Emit = () => {};

  wire(emit: Emit): void {
    this.emit = emit;
  }

  private say(text: string, lang: string, channel: Channel): void {
    const turn: CareTurn = { speaker: "agent", text, language: lang, timestamp: new Date().toISOString(), channel };
    checkinSession.appendTurn(turn);
    this.emit(turn);
  }

  /** Start (or resume) today's check-in with a greeting grounded in her last check-in. */
  open(channel: Channel = "web"): string {
    const fresh = !checkinSession.isActive();
    const s = checkinSession.start();
    if (!fresh && s.transcript.length) return s.transcript.filter((t) => t.speaker === "agent").at(-1)?.text ?? "";
    const p = householdStore.profile();
    const lang = p.language;
    checkinSession.setLanguage(lang);
    const firstMissing = missingRequired(s.fields, s.values)[0];
    const hello = pick(lang, { hi: `नमस्ते ${p.name} जी, आज का हाल-चाल ले लेते हैं।`, en: `Hello ${p.name}, let's do today's check-in.` });
    const text = [hello, memoryCallback(lang), firstMissing ? question(firstMissing, lang) : ""].filter(Boolean).join(" ");
    checkinSession.setAsking(firstMissing?.id ?? null);
    this.say(text, lang, channel);
    return text;
  }

  /** One spoken/dictated/typed answer from her. */
  async handle(text: string, opts: { language?: string; source: Provenance }): Promise<CheckinTurnResult> {
    const trimmed = text.trim();
    const channel: Channel = opts.source === "phone" ? "phone" : opts.source === "watch" ? "watch" : "web";
    if (!checkinSession.isActive()) this.open(channel);
    const lang = detectLanguageFromText(trimmed, opts.language);
    checkinSession.setLanguage(lang);
    checkinSession.appendTurn({ speaker: "patient", text: trimmed, language: lang, timestamp: new Date().toISOString(), source: opts.source === "tap" ? "typed" : opts.source });
    this.emit(checkinSession.get().transcript.at(-1)!);

    if (!getLlm()) return this.handleBasic(trimmed, lang, opts.source, channel);

    const before = checkinSession.get();
    const out = await generateJson({
      label: "checkin",
      schema: TurnSchema,
      system: this.systemPrompt(),
      messages: [{ role: "user", content: this.context(trimmed, before.awaiting_confirmation) }],
    });

    const changed = checkinSession.setFields(
      out.updates.map((u) => ({ id: u.field_id, value: u.value })),
      opts.source
    );
    const after = checkinSession.get();
    const missing = missingRequired(after.fields, after.values);

    if (out.confirmed_submit && missing.length === 0 && (before.awaiting_confirmation || changed.length === 0)) {
      const record = checkinSession.submit();
      const say = this.outcomeLine(record, lang);
      this.say(say, lang, channel);
      void notifyCheckin(record).catch((err) => console.error("[checkin] notify failed:", err));
      return { say, changed, submitted: record, ai: true };
    }

    let say = out.say.trim();
    if (missing.length === 0) {
      checkinSession.setAwaitingConfirmation(true);
      if (!say) say = this.readBack(lang);
    } else if (!say) {
      say = question(missing[0]!, lang);
    }
    checkinSession.setAsking(missing[0]?.id ?? null);
    this.say(say, lang, channel);
    return { say, changed, submitted: null, ai: true };
  }

  /**
   * No AI key: deterministic Hindi / Hinglish / English understanding
   * (basicCheckin.ts). Same form, same questions, same read-back and save.
   */
  private handleBasic(text: string, lang: string, source: Provenance, channel: Channel): CheckinTurnResult {
    const before = checkinSession.get();
    const p = householdStore.profile();
    const hhmm = new Intl.DateTimeFormat("en-GB", { timeZone: p.timezone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
    const [h, m] = hhmm.split(":").map(Number);
    const r = parseBasic(text, { profile: p, fields: before.fields, values: before.values, asking: before.asking, nowMinutes: (h ?? 0) * 60 + (m ?? 0) });
    const hi = speechLang(lang) === "hi";

    // Read-back waiting for "haan, save kar do"
    if (before.awaiting_confirmation && r.updates.length === 0 && r.answer) {
      if (r.answer === "yes" && missingRequired(before.fields, before.values).length === 0) {
        const record = checkinSession.submit();
        const say = this.outcomeLine(record, lang);
        this.say(say, lang, channel);
        void notifyCheckin(record).catch((err) => console.error("[checkin] notify failed:", err));
        return { say, changed: [], submitted: record, ai: false };
      }
      checkinSession.setAwaitingConfirmation(false);
      const say = pick(lang, { hi: "ठीक है, क्या बदलना है? बोलिए।", en: "Okay — what should I change?" });
      this.say(say, lang, channel);
      return { say, changed: [], submitted: null, ai: false };
    }

    const updates: Array<{ id: string; value: unknown }> = [...r.updates];
    if (r.note) {
      const prev = typeof before.values.notes === "string" ? before.values.notes : "";
      updates.push({ id: "notes", value: prev ? `${prev} · ${r.note}` : r.note });
    }
    const changed = checkinSession.setFields(updates, source);
    const after = checkinSession.get();
    const missing = missingRequired(after.fields, after.values);

    const filled = changed
      .filter((id) => id !== "notes")
      .slice(0, 3)
      .map((id) => {
        const f = after.fields.find((x) => x.id === id)!;
        const med = f.group === "medicines" ? p.medications.find((x) => x.id === f.med_id) : undefined;
        // Amlodipine at 08:00 and 21:00 would otherwise read back as the same thing twice.
        const twice = med ? p.medications.filter((x) => x.name === med.name).length > 1 : false;
        const label = med
          ? twice
            ? hi
              ? `${med.time} वाली ${med.name}`
              : `${med.name} (${med.time})`
            : med.name
          : f.group === "medicines"
            ? f.label
            : hi
              ? f.label_hi
              : f.label;
        return `${label}: ${optionLabel(f, after.values[id]!, hi ? "hi" : "en")}`;
      });
    const ack = filled.length
      ? pick(lang, { hi: `लिख लिया — ${filled.join(", ")}।`, en: `Noted — ${filled.join(", ")}.` })
      : r.note
        ? pick(lang, { hi: "ठीक है, मैंने लिख लिया।", en: "Okay, I've noted that." })
        : "";

    let say: string;
    if (missing.length === 0) {
      checkinSession.setAwaitingConfirmation(true);
      checkinSession.setAsking(null);
      say = [ack, this.readBack(lang)].filter(Boolean).join(" ");
    } else {
      checkinSession.setAsking(missing[0]!.id);
      say = [ack, question(missing[0]!, lang)].filter(Boolean).join(" ");
    }
    this.say(say, lang, channel);
    return { say, changed, submitted: null, ai: false };
  }

  /** Taps can finish the form too; submitting from the screen skips the spoken yes. */
  submitFromTap(): CheckInRecord {
    const record = checkinSession.submit();
    const lang = checkinSession.get().language;
    this.say(this.outcomeLine(record, lang), lang, "web");
    void notifyCheckin(record).catch((err) => console.error("[checkin] notify failed:", err));
    return record;
  }

  private readBack(lang: string): string {
    const s = checkinSession.get();
    const hi = speechLang(lang) === "hi";
    const parts = s.fields
      .filter((f) => f.group !== "notes" && s.values[f.id] !== null && s.values[f.id] !== "none")
      .slice(0, 6)
      .map((f) => `${hi ? f.label_hi : f.label}: ${optionLabel(f, s.values[f.id]!, hi ? "hi" : "en")}`);
    return pick(lang, {
      hi: `मैंने लिखा है — ${parts.join(", ")}। सेव कर दूँ?`,
      en: `Here's what I have — ${parts.join(", ")}. Shall I save it?`,
    });
  }

  private outcomeLine(record: CheckInRecord, lang: string): string {
    const contacts = householdStore.contacts();
    const doctor = contacts.find((c) => c.role === "doctor")?.name ?? pick(lang, { hi: "डॉक्टर", en: "your doctor" });
    const family = contacts.find((c) => c.role === "family")?.name ?? pick(lang, { hi: "परिवार", en: "your family" });
    const reason = record.reasons[0] ?? "";
    if (record.risk === "green") {
      return pick(lang, { hi: "धन्यवाद! सब ठीक लग रहा है। आज का चेक-इन सेव हो गया।", en: "Thank you! Everything looks fine. Today's check-in is saved." });
    }
    if (record.risk === "amber") {
      return pick(lang, {
        hi: `धन्यवाद, सेव हो गया। ${reason} — यह मैं ${doctor} और ${family} को बता रही हूँ।`,
        en: `Thanks, it's saved. ${reason} — I'm letting ${doctor} and ${family} know.`,
      });
    }
    return pick(lang, {
      hi: `यह ज़रूरी है: ${reason}। मैं अभी ${family} को फ़ोन कर रही हूँ। कृपया बैठ कर आराम कीजिए।`,
      en: `This needs attention: ${reason}. I'm calling ${family} now. Please sit down and rest.`,
    });
  }

  private systemPrompt(): string {
    const p = householdStore.profile();
    return [
      `You fill in ${p.full_name}'s daily health check-in form from what she says. She is ${p.age}, has ${p.conditions.join(", ") || "no recorded conditions"}, and speaks ${p.language === "hi-IN" ? "Hindi / Hinglish" : p.language}.`,
      `Medicines: ${p.medications.map((m) => `${m.name} at ${m.time}${m.purpose ? ` (${m.purpose})` : ""}`).join("; ")}.`,
      "Rules:",
      "- Put every answer she gave into `updates`, using exact field ids and option values. One sentence can answer several fields (\"le li, par uthte hi chakkar aaya\" → morning doses taken + dizziness mild). Corrections overwrite earlier answers.",
      "- Doses: 'taken' if she took it, 'missed' if she forgot/skipped, 'not_yet' if its time hasn't come yet today. If she says she took 'the morning tablets', mark every morning dose.",
      "- Symptoms: none / mild / severe (fever: none / mild / high). 'thoda' = mild, 'bahut' = severe. Never guess an answer she did not give.",
      "- Readings only if she says a number. Put anything else she mentions, in her words, into `notes` (append, short).",
      "- Then ask about ONE unanswered required field, briefly and warmly. Group the medicine questions naturally.",
      "- When nothing required is unanswered, read back a one-sentence summary and ask if you should save it. Set confirmed_submit=true only after that read-back, when she says yes.",
      "- Reply in her language (Hindi in Devanagari for Hindi/Hinglish, otherwise simple English). At most two short sentences. Never give medical advice or diagnoses.",
    ].join("\n");
  }

  private context(text: string, awaitingConfirmation: boolean): string {
    const s = checkinSession.get();
    const now = new Intl.DateTimeFormat("en-IN", { timeZone: householdStore.profile().timezone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
    const recent = s.transcript.slice(-8).map((t) => `${t.speaker === "agent" ? "Assistant" : "Her"}: ${t.text}`).join("\n");
    return [
      `Local time now: ${now}.`,
      "Form (current values):",
      ...s.fields.map((f) => fieldLine(f, s.values[f.id] ?? null)),
      awaitingConfirmation ? "\nYou already read back the summary and asked to save." : "",
      `\nConversation:\n${recent}`,
      `\nShe just said: "${text}"`,
    ].join("\n");
  }
}

export const checkinAgent = new CheckinAgent();
