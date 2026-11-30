/**
 * Spoken replies with the browser's own speech synthesis (no key, no server
 * audio). Picks a Hindi or Indian-English voice when the device has one.
 */

let voices: SpeechSynthesisVoice[] = [];

function loadVoices(): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  voices = window.speechSynthesis.getVoices();
}

if (typeof window !== "undefined" && "speechSynthesis" in window) {
  loadVoices();
  window.speechSynthesis.onvoiceschanged = loadVoices;
}

const DEVANAGARI = /[ऀ-ॿ]/;

function pickVoice(lang: string, text: string): SpeechSynthesisVoice | null {
  if (!voices.length) loadVoices();
  const wantHindi = DEVANAGARI.test(text) || lang.toLowerCase().startsWith("hi");
  const prefs = wantHindi ? ["hi-IN", "hi"] : ["en-IN", "en-GB", "en-US", "en"];
  for (const p of prefs) {
    const v = voices.find((x) => x.lang.toLowerCase().replace("_", "-").startsWith(p.toLowerCase()));
    if (v) return v;
  }
  return null;
}

export function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function speak(text: string, lang = "en-IN", hooks?: { onStart?: () => void; onEnd?: () => void }): void {
  if (!canSpeak() || !text.trim()) {
    hooks?.onEnd?.();
    return;
  }
  const u = new SpeechSynthesisUtterance(text);
  const voice = pickVoice(lang, text);
  if (voice) u.voice = voice;
  u.lang = voice?.lang ?? (DEVANAGARI.test(text) ? "hi-IN" : "en-IN");
  u.rate = 0.95;
  u.onstart = () => hooks?.onStart?.();
  u.onend = () => hooks?.onEnd?.();
  u.onerror = () => hooks?.onEnd?.();
  window.speechSynthesis.speak(u);
}

/** Barge-in: stop talking the moment she presses the mic. */
export function stopSpeaking(): void {
  if (canSpeak()) window.speechSynthesis.cancel();
}
