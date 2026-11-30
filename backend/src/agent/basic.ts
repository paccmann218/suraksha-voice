import { householdStore } from "../household/store.js";
import type { Contact } from "../household/types.js";
import type { Surface, UiAction } from "./surface.js";

/**
 * Keyword commands that work with no AI key (navigation, start check-in, call
 * someone). Hindi, Hinglish and English.
 */

export type BasicIntent =
  | { kind: "navigate"; route: string }
  | { kind: "start_checkin" }
  | { kind: "call"; contact: Contact }
  | null;

const NAV: Array<[RegExp, string]> = [
  [/(check.?in|checkin|health form|हाल.?चाल|चेक.?इन|jaanch|haal chaal|aaj ka form)/i, "/checkin"],
  [/(doctor|dashboard|report|trend|डॉक्टर|रिपोर्ट)/i, "/doctor"],
  [/(profile|medicine list|dawai (ki )?list|contacts?|family list|प्रोफ़ाइल|प्रोफाइल|दवाई की लिस्ट)/i, "/profile"],
  [/(command|timeline|टाइमलाइन)/i, "/command"],
  [/(sos|emergency page|help page|इमरजेंसी)/i, "/sos"],
  [/\b(home|landing|main page|होम)\b/i, "/"],
];

const OPEN = /(open|go to|show|take me|kholo|khol do|dikhao|chalo|le chalo|खोलो|दिखाओ|चलो)/i;
const START = /(start|shuru|begin|शुरू)/i;
const CALL = /(call|phone|ring|dial|baat karao|baat karwa|lagao|फ़ोन|फोन|कॉल)/i;

function aliasesFor(c: Contact): string[] {
  const out = [c.name, c.name.split(" ")[0]!, c.relation, c.id];
  const hi: Record<string, string[]> = {
    son: ["beta", "बेटा", "बेटे"],
    daughter: ["beti", "बेटी"],
    neighbour: ["padosi", "पड़ोसी", "neighbor"],
    doctor: ["doctor", "डॉक्टर", "daktar"],
  };
  out.push(...(hi[c.relation.toLowerCase()] ?? []));
  return out.filter(Boolean).map((s) => s.toLowerCase());
}

export function findContact(text: string): Contact | null {
  const lower = text.toLowerCase();
  for (const c of householdStore.contacts()) {
    if (aliasesFor(c).some((a) => a.length >= 3 && lower.includes(a))) return c;
  }
  return null;
}

// Hindi / Hinglish verbs → the English words used in button labels
const SYNONYMS: Array<[RegExp, string]> = [
  [/\b(sunao|suna do|padho|padh do|bolo|bol do|read)\b|(सुनाओ|पढ़ो)/gi, "read"],
  [/\b(save|sev|save karo|save kar do|rakh do)\b|(सेव)/gi, "save"],
  [/\b(shuru|start|chalu)\b|(शुरू|चालू)/gi, "start turn on"],
  [/\b(band|off|stop|close)\b|(बंद)/gi, "turn off close"],
  [/\b(girna|gir|fall|girne)\b/gi, "fall"],
  [/\b(madad|help)\b|(मदद)/gi, "help"],
  [/\b(theek|thik|okay|fine)\b|(ठीक)/gi, "okay"],
  [/\b(jod|jodo|add)\b|(जोड़)/gi, "add"],
  [/\b(hatao|hata do|remove|delete)\b|(हटाओ)/gi, "remove"],
  [/\b(pahunch|reached|arrived|aa gaya|aa gayi)\b/gi, "reached arrived"],
  [/\b(nikal|on my way|aa raha|aa rahi|going)\b/gi, "way"],
];

const STOP = new Set(["the", "a", "an", "to", "of", "and", "for", "my", "her", "this", "that", "please", "ko", "ka", "ki", "ke", "do", "karo", "kar", "is", "it", "now", "abhi", "on"]);

function tokens(s: string): string[] {
  let t = s.toLowerCase();
  for (const [re, en] of SYNONYMS) t = t.replace(re, ` ${en} `);
  return t.split(/[^a-z0-9ऀ-ॿ]+/).filter((w) => w.length >= 3 && !STOP.has(w));
}

/** Press the page button whose label best matches what she said (no AI key needed). */
export function matchSurfaceAction(text: string, surface: Surface): UiAction | null {
  const said = new Set(tokens(text));
  if (!said.size) return null;
  let best: { id: string; score: number } | null = null;
  for (const a of surface.actions ?? []) {
    const label = tokens(`${a.label} ${a.id.replace(/_/g, " ")}`);
    const score = label.filter((w) => said.has(w)).length;
    if (score > 0 && (!best || score > best.score)) best = { id: a.id, score };
  }
  return best && best.score >= (said.size <= 2 ? 1 : 2) ? { type: "click", id: best.id } : null;
}

/** "Rahul ka number 98450 12345 hai" → fill that contact's phone field on the page. */
export function matchPhoneField(text: string, surface: Surface): UiAction | null {
  const num = /(\+?\d[\d\s-]{8,}\d)/.exec(text);
  if (!num) return null;
  const digits = num[1]!.replace(/[^\d+]/g, "");
  const contact = findContact(text);
  const self = /\b(mera|meri|my|apna|her|uska|unka)\b|(मेरा)/i.test(text) && !contact;
  const id = contact ? `contact_${contact.id}_phone` : self ? "phone" : null;
  if (!id || !surface.fields?.some((f) => f.id === id)) return null;
  const value = digits.startsWith("+") ? digits : digits.length === 10 ? `+91${digits}` : `+${digits}`;
  return { type: "set_field", id, value };
}

export function basicIntent(text: string): BasicIntent {
  if (CALL.test(text)) {
    const contact = findContact(text);
    if (contact) return { kind: "call", contact };
  }
  for (const [re, route] of NAV) {
    if (!re.test(text)) continue;
    if (route === "/checkin" && START.test(text)) return { kind: "start_checkin" };
    if (OPEN.test(text) || text.trim().split(/\s+/).length <= 4) return { kind: "navigate", route };
  }
  return null;
}
