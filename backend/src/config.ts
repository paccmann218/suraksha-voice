import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Runtime configuration. Every key is optional: the server boots and serves the
 * app with none of them set, and each feature reports "key not set" on its own.
 *
 * .env lookup (first value wins, real environment beats both files):
 *   1. <repo>/.env      (docker compose and `npm run dev` from the repo root)
 *   2. <cwd>/.env       (running inside backend/)
 */
const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, "../../.env"), quiet: true } as dotenv.DotenvConfigOptions);
dotenv.config({ quiet: true } as dotenv.DotenvConfigOptions);

/**
 * Values copied straight from .env.example ("your-wispr-flow-api-key",
 * "+91XXXXXXXXXX", "https://your-public-url.example") count as NOT set, so
 * `cp .env.example .env` still gives "key not set" instead of broken calls.
 */
export function isPlaceholder(v: string): boolean {
  const t = v.trim();
  return /^(your[-_ ]|<.*>$|changeme$|change-me$|placeholder$|replace[-_ ]?me$|todo$|\.\.\.$)/i.test(t) || /XXXX/.test(t) || /your-[a-z-]+\.example/i.test(t);
}

/** Read an env var; blank or placeholder values return "". Use for every key, number and URL. */
export function env(name: string): string {
  const v = process.env[name];
  if (v === undefined) return "";
  const t = v.trim();
  return t === "" || isPlaceholder(t) ? "" : t;
}

function str(name: string, fallback = ""): string {
  return env(name) || fallback;
}

function num(name: string, fallback: number): number {
  const n = Number(env(name));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const v = env(name);
  if (!v) return fallback;
  return ["1", "true", "yes", "on"].includes(v.trim().toLowerCase());
}

export type LlmProviderName = "gemini" | "anthropic";

export const config = {
  port: num("PORT", 3001),
  host: str("HOST", "0.0.0.0"),
  dataDir: path.resolve(str("DATA_DIR", path.resolve(here, "../data"))),
  seedFile: path.resolve(here, "../seed/household.json"),

  /** Wispr Flow speech-to-text — the only STT in the product. */
  wisprMode: (str("WISPR_MODE", "rest") === "stream" ? "stream" : "rest") as "rest" | "stream",

  /** LLM: auto picks the first provider that has a key. */
  llmProvider: str("LLM_PROVIDER", "auto").toLowerCase() as "auto" | LlmProviderName,
  geminiModel: str("GEMINI_MODEL", "gemini-2.5-flash"),
  anthropicModel: str("ANTHROPIC_MODEL", "claude-opus-5-5"),
  anthropicEffort: str("ANTHROPIC_EFFORT", "low") as "low" | "medium" | "high",

  /** Twilio (calls, WhatsApp, SMS). Without credentials everything is simulated and labelled. */
  twilioAccountSid: str("TWILIO_ACCOUNT_SID"),
  twilioAuthToken: str("TWILIO_AUTH_TOKEN"),
  twilioVoiceFrom: str("TWILIO_VOICE_FROM"),
  twilioSmsFrom: str("TWILIO_SMS_FROM"),
  twilioWhatsappFrom: str("TWILIO_WHATSAPP_FROM"),
  twilioVoiceName: str("TWILIO_VOICE_NAME", "Polly.Aditi"),
  /** Repoint the Twilio number's inbound SMS webhook at PUBLIC_URL on boot. Off by default. */
  twilioSyncWebhooks: bool("TWILIO_SYNC_WEBHOOKS", false),

  /**
   * Public https origin that reaches this app (e.g. an ngrok URL for port 3000).
   * Needed for "press 1" on calls, call-status callbacks, SMS replies and links.
   * Filled at boot when NGROK_AUTHTOKEN opens a tunnel.
   */
  publicUrl: str("PUBLIC_URL", str("PUBLIC_API_URL")).replace(/\/$/, ""),
  /** Web origin used in links sent to family (defaults to publicUrl, then localhost). */
  publicWebUrl: str("PUBLIC_WEB_URL").replace(/\/$/, ""),
  ngrokAuthtoken: str("NGROK_AUTHTOKEN"),

  /** Escalation and SOS timing. */
  escalationAckTimeoutMs: num("ESCALATION_ACK_TIMEOUT_MS", 45_000),
  simulatedAckTimeoutMs: num("SIMULATED_ACK_TIMEOUT_MS", 20_000),
  fallNoResponseMs: num("FALL_NO_RESPONSE_MS", 60_000),
  sosCheckinIntervalMs: num("SOS_CHECKIN_INTERVAL_MS", 30_000),
  sosMaxCheckins: num("SOS_MAX_CHECKINS", 4),
};

export function webOrigin(): string {
  return config.publicWebUrl || config.publicUrl || "http://localhost:3000";
}
