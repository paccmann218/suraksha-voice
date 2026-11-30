import { config } from "../config.js";
import { toWisprWavBase64 } from "./audio.js";
import { transcribe, type WisprContextInput, type WisprTranscript } from "./wispr.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Speech captured on a phone call (Twilio <Record>) → Wispr Flow.
 * The recording is fetched as WAV (8 kHz), converted to 16 kHz mono PCM16 and
 * sent to Wispr with the same page/household context as the web and watch.
 * The recording is deleted from Twilio afterwards — only the transcript is kept.
 */
export async function transcribePhoneRecording(
  recordingUrl: string,
  context: WisprContextInput,
  recordingSid?: string
): Promise<WisprTranscript & { duration_ms: number }> {
  if (!config.twilioAccountSid || !config.twilioAuthToken) throw new Error("Twilio not configured");
  const auth = Buffer.from(`${config.twilioAccountSid}:${config.twilioAuthToken}`).toString("base64");
  const url = recordingUrl.endsWith(".wav") ? recordingUrl : `${recordingUrl}.wav`;

  // The file can take a moment to appear after the <Record> action fires.
  let wav: Buffer | null = null;
  for (let attempt = 0; attempt < 5 && !wav; attempt++) {
    const res = await fetch(url, { headers: { Authorization: `Basic ${auth}` }, signal: AbortSignal.timeout(6_000) });
    if (res.ok) wav = Buffer.from(await res.arrayBuffer());
    else if (res.status === 404) await sleep(400 * (attempt + 1));
    else throw new Error(`Recording fetch failed: HTTP ${res.status}`);
  }
  if (!wav) throw new Error("Recording not available yet");

  const audio = toWisprWavBase64(wav);
  const started = Date.now();
  const t =
    audio.durationMs < 300 || audio.rms < 0.003
      ? { text: "", detected_language: null, total_time_ms: null }
      : await transcribe(audio.base64, context, { timeoutMs: 9_000 });
  console.log(`[wispr] phone audio ${audio.durationMs}ms → "${t.text}" in ${Date.now() - started}ms`);

  if (recordingSid) void deleteRecording(recordingSid, auth);
  return { ...t, duration_ms: audio.durationMs };
}

async function deleteRecording(sid: string, auth: string): Promise<void> {
  try {
    await fetch(`https://api.twilio.com/2010-04-01/Accounts/${config.twilioAccountSid}/Recordings/${sid}.json`, {
      method: "DELETE",
      headers: { Authorization: `Basic ${auth}` },
      signal: AbortSignal.timeout(6_000),
    });
  } catch {
    /* best effort */
  }
}

export type FamilyDecision = "yes" | "no" | "unclear";

const YES =
  /\b(yes|yeah|yep|ok|okay|sure|coming|on my way|going|i'?ll go|will go|leaving now|haan|haa+n|han|ji haan|aa raha|aa rahi|aa rahe|aata hoon|aati hoon|ja raha|ja rahi|nikal raha|nikal rahi|pahunch(ta|ti) hoon|abhi aaya|abhi aati|abhi aata)\b|(हाँ|हां|आ रहा|आ रही|आ रहे|जा रहा|जा रही|निकल रहा|निकल रही|अभी आता|अभी आती)/i;
const NO =
  /\b(no|nope|can'?t|cannot|not able|unable|busy|not coming|nahi aa|nahin aa|nahi ja|nahin ja|nahi aa sakta|nahi aa sakti|mushkil|out of town|bahar hoon)\b|(नहीं आ|नहीं जा|नहीं हो पाएगा|बाहर हूँ)/i;

/** What a family member said on the alert call: going, can't, or unclear. */
export function classifyFamilyReply(text: string): FamilyDecision {
  const t = text.trim();
  if (!t) return "unclear";
  const no = NO.test(t);
  const yes = YES.test(t);
  if (no && !/\b(no problem|koi baat nahi|koi problem nahi)\b/i.test(t)) return "no";
  if (yes) return "yes";
  return "unclear";
}
