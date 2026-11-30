import type { FieldValue, Profile } from "../household/types.js";
import type { FormField } from "./form.js";

/**
 * Basic mode: fills the check-in form from what she says WITHOUT an AI key.
 * Deterministic Hindi / Hinglish / English rules, in the spirit of a nurse's
 * form: a field is filled only when the sentence clearly answers it. Short
 * replies ("haan", "nahi", "le li") answer the question that was just asked.
 * With an AI key the LLM agent is used instead; this is the keyless fallback.
 */

export interface BasicResult {
  updates: Array<{ id: string; value: string | number }>;
  /** Short yes/no answer (used for the question asked, and for "save?"). */
  answer: "yes" | "no" | null;
  /** She said something the rules couldn't place — kept in notes, in her words. */
  note: string | null;
}

const NEG = /\b(nahi|nahin|nhi|nai|no|not|never|koi nahi|bilkul nahi|na)\b|(नहीं|नही|ना)/i;
const SEVERE = /\b(bahut|bohot|bahot|zyada|jyada|jada|tez|severe|very|bad|terrible|unbearable)\b|(बहुत|ज़्यादा|ज्यादा|तेज़|तेज)/i;
const MILD = /\b(thoda|thodi|thora|halka|halki|mild|little|slight|slightly|kam|bit)\b|(थोड़ा|थोड़ी|हल्का|हल्की|कम)/i;

const YES_SHORT = /^(haan+|haa+|han|ha|ji|jee|ji haan|haan ji|yes|yeah|yep|yup|ok|okay|theek hai|thik hai|sahi|bilkul|kar do|save|save kar do|haan save kar do|हाँ|हां|जी|ठीक है|कर दो)\b/i;
const NO_SHORT = /^(nahi|nahin|nhi|nai|na|no|nope|nahi ji|नहीं|ना)\b/i;
const ALL_GOOD = /\b(sab theek|sab thik|sab badhiya|sab accha|koi (dikkat|takleef|problem|pareshani) nahi|kuch nahi|no problems?|all good|everything('s| is)? (fine|good)|feeling (fine|good|well)|i'?m (fine|good|well))\b|(सब ठीक|कोई तकलीफ़? नहीं|कोई दिक्कत नहीं)/i;

const TAKEN = /\b(le li|le liya|le lee|li hai|li thi|liya|li|kha li|kha liya|kha lee|khayi|khaai|took|taken|have taken|had|done)\b|(ले ली|ले लिया|ली है|खा ली|खा लिया|ली)/i;
const MISSED = /\b(bhool|bhul|bhoola|bhooli|bhuli|nahi li|nahin li|nahi liya|nahi khayi|nahi khai|nahi khaai|miss|missed|forgot|forget|skip|skipped|chhoot|chhut|chut)\w*|(भूल|छूट|नहीं ली|नहीं खाई)/i;
const NOT_YET = /\b(abhi nahi|abhi nahin|baad mein|baad me|later|not yet|abhi time nahi)\b|(अभी नहीं|बाद में)/i;
const MED_GENERIC = /\b(goli|goliyan|goliyaan|dawai|dawaiyan|dawa|dava|medicine|medicines|tablet|tablets|pill|pills|wali|wala|waali|waala|vali|vala|dose|doses)\b|(दवा|दवाई|दवाइयाँ|गोली|गोलियाँ)/i;
const MORNING = /\b(subah|morning|nashte|breakfast|savere)\b|(सुबह|नाश्ते)/i;
const EVENING = /\b(raat|night|shaam|sham|evening|dinner)\b|(रात|शाम)/i;
const ALL_DOSES = /\b(dono|sab|saari|sari|all|both|every)\b|(दोनों|सब|सारी)/i;

const SYMPTOMS: Array<{ id: string; re: RegExp }> = [
  { id: "chest_pain", re: /\b(seene|seena|sine|chest|chhati|chaati)\b|(सीने|सीना|छाती)/i },
  { id: "breathlessness", re: /\b(saans|sans|saas|breath|breathless|breathing)\w*|(साँस|सांस)/i },
  { id: "dizziness", re: /\b(chakkar|chakar|chakkar|dizzy|dizziness|giddy|sir ghoom|sar ghoom|sir ghum)\w*|(चक्कर)/i },
  { id: "fever", re: /\b(bukhar|bukhaar|fever|temperature|thand lag|chills?)\b|(बुखार|ठंड)/i },
  { id: "pain", re: /\b(dard|pain|ache|aching|hurts?)\b|(दर्द)/i },
];

const BODY = /\b(ghutna|ghutne|knee|knees|kamar|back|pet|stomach|sir|head|pair|legs?|haath|hands?|kandha|shoulder|joints?)\b|(घुटन|कमर|पेट|सिर|पैर|हाथ|कंधा)/i;

/** Split into clauses so "dard nahi par chakkar aaya" keeps each negation local. */
function clauses(text: string): string[] {
  return text
    .split(/[,.;!?\n]|\b(?:aur|and|par|lekin|but|magar|phir|then)\b|(?:और|पर|लेकिन|मगर)/i)
    .map((c) => (c ?? "").trim())
    .filter(Boolean);
}

const FINE = /\b(theek|thik|fine|normal|okay|ok|sahi|achha|accha|better|behtar)\b|(ठीक|बेहतर)/i;

function level(clause: string, isFever: boolean): string {
  const fine = FINE.test(clause);
  const neg = NEG.test(clause);
  if (fine && neg) return SEVERE.test(clause) ? (isFever ? "high" : "severe") : "mild"; // "theek nahi" = not fine
  if (neg || fine) return "none";
  if (SEVERE.test(clause)) return isFever ? "high" : "severe";
  return "mild";
}

function medAliases(profile: Profile): Map<string, RegExp> {
  const out = new Map<string, RegExp>();
  for (const m of profile.medications) {
    const name = m.name.split(" ")[0]!.toLowerCase();
    const words = [name];
    const purpose = (m.purpose ?? "").toLowerCase();
    if (/blood pressure|\bbp\b/.test(purpose)) words.push("bp", "b\\.p", "blood pressure", "pressure");
    if (/sugar|diabet/.test(purpose)) words.push("sugar", "shugar", "diabetes", "शुगर");
    out.set(m.id, new RegExp(`(${words.join("|")})`, "i"));
  }
  return out;
}

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function parseBasic(
  text: string,
  ctx: { profile: Profile; fields: FormField[]; values: Record<string, FieldValue>; asking: string | null; nowMinutes: number }
): BasicResult {
  const t = text.trim();
  const updates = new Map<string, string | number>();
  const set = (id: string, v: string | number) => {
    if (ctx.fields.some((f) => f.id === id)) updates.set(id, v);
  };
  const words = t.split(/\s+/).filter(Boolean).length;
  const short = words <= 4;
  const answer: BasicResult["answer"] = short && NO_SHORT.test(t) ? "no" : short && YES_SHORT.test(t) ? "yes" : null;

  // ── Medicines
  const aliases = medAliases(ctx.profile);
  const doseFields = ctx.fields.filter((f) => f.group === "medicines" && f.med_id);
  for (const c of clauses(t)) {
    const status = NOT_YET.test(c) ? "not_yet" : MISSED.test(c) ? "missed" : TAKEN.test(c) && !NEG.test(c) ? "taken" : TAKEN.test(c) ? "missed" : null;
    if (!status) continue;
    const named = doseFields.filter((f) => aliases.get(f.med_id!)?.test(c));
    const generic = MED_GENERIC.test(c);
    if (!named.length && !generic) continue;
    let targets = named.length ? named : doseFields;
    const meds = ctx.profile.medications;
    const timeOf = (f: FormField) => minutes(meds.find((m) => m.id === f.med_id)?.time ?? "08:00");
    if (MORNING.test(c) && !EVENING.test(c)) targets = targets.filter((f) => timeOf(f) < 12 * 60);
    else if (EVENING.test(c) && !MORNING.test(c)) targets = targets.filter((f) => timeOf(f) >= 12 * 60);
    else if (!ALL_DOSES.test(c)) {
      // "le li" with no time → the doses already due; "abhi nahi" → the ones still to come
      targets = status === "not_yet" ? targets.filter((f) => timeOf(f) > ctx.nowMinutes) : targets.filter((f) => timeOf(f) <= ctx.nowMinutes + 30);
      if (!targets.length && named.length) targets = named;
    }
    for (const f of targets) set(f.id, status);
  }

  // "le li" / "bhool gayi" with no medicine named answers the dose just asked about
  const askingDose = ctx.fields.find((f) => f.id === ctx.asking && f.group === "medicines");
  if (askingDose && !updates.has(askingDose.id)) {
    if (NOT_YET.test(t)) set(askingDose.id, "not_yet");
    else if (MISSED.test(t)) set(askingDose.id, "missed");
    else if (TAKEN.test(t) && !NEG.test(t)) set(askingDose.id, "taken");
  }

  // ── Symptoms (per clause, so negation stays local)
  for (const c of clauses(t)) {
    const chest = SYMPTOMS[0]!.re.test(c);
    for (const s of SYMPTOMS) {
      if (!s.re.test(c)) continue;
      if (s.id === "pain" && chest) continue; // "seene mein dard" is chest pain, not "other pain"
      set(s.id, level(c, s.id === "fever"));
      if (s.id === "pain" && !NEG.test(c)) {
        const where = BODY.exec(c);
        if (where) set("pain_where", where[0]);
      }
    }
  }

  // "Sab theek hai / koi takleef nahi" while being asked about symptoms → no symptoms
  const askingField = ctx.fields.find((f) => f.id === ctx.asking);
  const allGood = ALL_GOOD.test(t);
  if (allGood && (askingField?.group === "symptoms" || /takleef|dikkat|problem|pareshani|तकलीफ|दिक्कत/i.test(t))) {
    for (const f of ctx.fields.filter((x) => x.group === "symptoms" && x.type === "choice" && x.id !== "wound")) {
      if (ctx.values[f.id] == null && !updates.has(f.id)) set(f.id, "none");
    }
  }

  // ── Readings
  const sugar = /(sugar|shugar|glucose|reading|शुगर)[^\d]{0,20}(\d{2,3})/i.exec(t);
  if (sugar) set("sugar_mgdl", Number(sugar[2]));
  const bp = /(\d{2,3})\s*(?:\/|by|over|par|pe|बाय)\s*(\d{2,3})/i.exec(t);
  if (bp) {
    set("bp_systolic", Number(bp[1]));
    set("bp_diastolic", Number(bp[2]));
  }
  const lone = /^\D*(\d{2,3})\D*$/.exec(t);
  if (lone && askingField?.type === "number") set(askingField.id, Number(lone[1]));

  // ── Sleep
  if (/\b(neend|nind|sleep|slept|soi|soya|so gayi|so gaya)\b|(नींद|सोई|सोया)/i.test(t)) {
    const poor = /\b(nahi aayi|nahi aai|kharab|bad|poor|kam|toot|baar baar|didn'?t sleep|not well|nahi soi|nahi so)\b|(खराब|नहीं आई|टूट)/i.test(t);
    const good = /\b(achhi|acchi|achchi|badhiya|good|well|theek se|achha|gehri|deep)\b|(अच्छी|बढ़िया)/i.test(t);
    set("sleep", poor ? "poor" : good ? "good" : "ok");
  }

  // ── Meals
  if (/\b(khana|khaana|khaya|khaaya|khayi|nashta|breakfast|lunch|dinner|meal|meals|ate|eaten|roti|chawal)\b|(खाना|खाया|नाश्ता)/i.test(t)) {
    const skipped = /\b(nahi khaya|nahi khaaya|nahi khayi|nahi kha|skip|skipped|didn'?t eat|not eaten|bhookh nahi)\b|(नहीं खाया|भूख नहीं)/i.test(t);
    set("meals", skipped ? "skipped" : MILD.test(t) ? "less" : "normal");
  }

  // ── A short yes / no answers the question just asked ("sab theek" counts as yes for sleep / meals / wound)
  const reply = answer ?? (allGood && askingField && (askingField.group === "day" || askingField.id === "wound") ? "yes" : null);
  if (reply && askingField && !updates.has(askingField.id) && askingField.type === "choice") {
    const yes = reply === "yes";
    const map: Record<string, [string, string]> = {
      medicines: ["taken", "missed"],
      symptoms: ["mild", "none"],
      day: askingField.id === "meals" ? ["normal", "skipped"] : ["good", "poor"],
    };
    const doseTime = askingField.group === "medicines"
      ? minutes(ctx.profile.medications.find((x) => x.id === askingField.med_id)?.time ?? "00:00")
      : 0;
    if (askingField.group === "medicines" && doseTime > ctx.nowMinutes + 30) map.medicines = ["taken", "not_yet"];
    const pair = askingField.id === "wound" ? (["fine", "redness"] as [string, string]) : map[askingField.group];
    if (pair) set(askingField.id, yes ? pair[0] : pair[1]);
  }

  const understood = updates.size > 0 || answer !== null;
  return {
    updates: [...updates].map(([id, value]) => ({ id, value })),
    answer,
    note: understood ? null : t.slice(0, 200),
  };
}
