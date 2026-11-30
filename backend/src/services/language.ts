/**
 * Language helpers. Wispr Flow returns `detected_language` (ISO 639-1); typed
 * or dictated text is classified by script and common Hinglish words.
 */

const SCRIPTS: Array<[RegExp, string]> = [
  [/[ऀ-ॿ]/, "hi-IN"],
  [/[઀-૿]/, "gu-IN"],
  [/[஀-௿]/, "ta-IN"],
  [/[ఀ-౿]/, "te-IN"],
  [/[ಀ-೿]/, "kn-IN"],
  [/[ഀ-ൿ]/, "ml-IN"],
  [/[ঀ-৿]/, "bn-IN"],
  [/[਀-੿]/, "pa-IN"],
];

/** Romanised Hindi words an elder is likely to use. */
const HINGLISH =
  /\b(main|mein|mujhe|mera|meri|nahi|nahin|bahut|dard|uth|gir|madad|thoda|zyada|hoon|hun|hai|haan|kya|kaise|accha|achha|theek|thik|beti|beta|dawai|dawa|goli|le li|li thi|chakkar|khana|neend|bukhar|saans|ji|abhi|aaj|kal|subah|raat|karo|kar do|bata|lagao|aaya|aayi|thi|tha|wali|wala|bhi|gayi|gaya|raha|rahi|hua|hui|kuch|sab|kya)\b/i;

export function normalizeLanguageCode(raw: string | null | undefined, fallback = "en-IN"): string {
  if (!raw?.trim()) return fallback;
  const code = raw.trim().replace(/_/g, "-");
  const base = code.split("-")[0]!.toLowerCase();
  if (!/^[a-z]{2}$/.test(base)) return fallback;
  return `${base}-IN`;
}

export function detectLanguageFromText(text: string, hinted?: string | null): string {
  if (hinted?.trim()) return normalizeLanguageCode(hinted);
  for (const [re, code] of SCRIPTS) if (re.test(text)) return code;
  if (HINGLISH.test(text)) return "hi-IN";
  return "en-IN";
}

/** Our spoken templates exist in Hindi and English; everything else uses English templates. */
export function speechLang(code: string): "hi" | "en" {
  return code.toLowerCase().startsWith("hi") ? "hi" : "en";
}

export function pick(lang: string, lines: { hi: string; en: string }): string {
  return speechLang(lang) === "hi" ? lines.hi : lines.en;
}
