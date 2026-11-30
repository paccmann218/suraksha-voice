/**
 * Safety floor: phrases that always start SOS, whatever page she is on and
 * whether or not an AI key is set. English, romanised Hindi and Devanagari.
 *
 * Symptom phrases ("chest pain", "seene mein dard") are skipped when negated
 * nearby ("no chest pain", "seene mein dard nahi hai") so a calm check-in
 * answer doesn't trigger an emergency.
 */

interface Rule {
  re: RegExp;
  reason: string;
  negatable: boolean;
}

const RULES: Rule[] = [
  { re: /\b(i (have )?fell|i fell down|i('ve| have) fallen|fallen down)\b/i, reason: "said she fell", negatable: false },
  { re: /\b(can'?t|cannot|unable to) (get up|stand( up)?|move)\b/i, reason: "can't get up", negatable: false },
  { re: /\b(can'?t|cannot) breathe\b/i, reason: "can't breathe", negatable: false },
  { re: /\b(help me|save me|call (an )?ambulance|emergency)\b(?!\s+(fill|with|to|understand|open|find|form))/i, reason: "asked for help", negatable: false },
  { re: /\b(chest pain|heart attack|pain in my chest)\b/i, reason: "chest pain", negatable: true },
  { re: /\b(gir (gayi|gai|gaya|padi|pada|gyi)|gir ke)\b/i, reason: "said she fell", negatable: false },
  { re: /\b(uth nahi|uth nahin|utha nahi|uth nhi|khadi nahi ho)\b/i, reason: "can't get up", negatable: false },
  { re: /\b(saans nahi|saans nahin|saans nhi aa)\b/i, reason: "can't breathe", negatable: false },
  { re: /\b(seene (me|mein|main) dard|chhati (me|mein) dard)\b/i, reason: "chest pain", negatable: true },
  { re: /\b(bachao|madad karo|madad chahiye|ambulance bulao)\b/i, reason: "asked for help", negatable: false },
  { re: /(गिर गई|गिर गयी|गिर गया|गिर पड़ी|गिर पड़ा)/, reason: "said she fell", negatable: false },
  { re: /(उठ नहीं|खड़ी नहीं हो)/, reason: "can't get up", negatable: false },
  { re: /(सांस नहीं|साँस नहीं)/, reason: "can't breathe", negatable: false },
  { re: /(सीने में दर्द|छाती में दर्द)/, reason: "chest pain", negatable: true },
  { re: /(बचाओ|मदद करो|मदद चाहिए|एम्बुलेंस)/, reason: "asked for help", negatable: false },
];

const NEGATION_BEFORE = /\b(no|not|without|koi|na)\s*$/i;
const NEGATION_AFTER = /^\s*(nahi|nahin|nhi|nahi hai|bilkul nahi|नहीं|not)\b/i;
const NEGATION_AFTER_DEV = /^\s*(नहीं|नही)/;

export interface DistressMatch {
  reason: string;
  phrase: string;
}

export function detectDistress(text: string): DistressMatch | null {
  for (const rule of RULES) {
    const m = rule.re.exec(text);
    if (!m) continue;
    if (rule.negatable) {
      const before = text.slice(Math.max(0, m.index - 12), m.index);
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 14);
      if (NEGATION_BEFORE.test(before) || NEGATION_AFTER.test(after) || NEGATION_AFTER_DEV.test(after)) continue;
    }
    return { reason: rule.reason, phrase: m[0] };
  }
  return null;
}

/** "I'm fine / theek hoon" — used by SOS triage without an AI key. */
export function soundsOkay(text: string): boolean {
  return /\b(i'?m (ok|okay|fine|alright)|i am (ok|okay|fine|alright)|no,? i'?m fine|theek hoon|thik hoon|theek hu|thik hu|main theek|sab theek|koi baat nahi|kuch nahi hua)\b/i.test(text) ||
    /(मैं ठीक|ठीक हूँ|ठीक हूं|सब ठीक)/.test(text);
}
