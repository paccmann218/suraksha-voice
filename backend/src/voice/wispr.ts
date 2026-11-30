import { env } from "../config.js";
/**
 * Wispr Flow speech-to-text (https://api-docs.wisprflow.ai).
 *
 * - transcribe(): REST, org API key, 16 kHz mono WAV (base64), with page context.
 * - mintClientToken(): short-lived JWT so a browser can stream to client_ws directly.
 * - warmup(): keeps the connection to Flow's servers warm before a turn.
 *
 * No key → WisprNotConfigured (the API turns that into 503 "wispr_key_not_set").
 */

const DEFAULT_BASE = "https://platform-api.wisprflow.ai/api/v1/dash";
/** Override only for tests / a proxy; defaults to Wispr's production API. */
const base = () => env("WISPR_BASE_URL").replace(/\/$/, "") || DEFAULT_BASE;

export class WisprNotConfigured extends Error {
  readonly code = "wispr_key_not_set";
  constructor() {
    super("Wispr Flow API key not set (WISPR_API_KEY).");
  }
}

export class WisprError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export interface WisprConversationMessage {
  role: "user" | "assistant";
  content: string;
}

export interface WisprContextInput {
  /** Plain-text description of the page and form state the user is looking at. */
  surfaceText?: string;
  /** Text around the cursor in the focused field, if any. */
  focused?: { before?: string; selected?: string; after?: string };
  /** Recent turns with the agent, oldest first. */
  conversation?: WisprConversationMessage[];
  /** Uncommon words likely to be spoken: medicine, family and doctor names. */
  dictionary?: string[];
  userFirstName?: string;
  userLastName?: string;
}

export interface WisprTranscript {
  text: string;
  detected_language: string | null;
  total_time_ms: number | null;
}

function apiKey(): string {
  return env("WISPR_API_KEY");
}

export function wisprConfigured(): boolean {
  return apiKey().length > 0;
}

/** ISO 639-1 codes the household speaks, e.g. WISPR_LANGUAGES=hi,en */
export function wisprLanguages(): string[] {
  return (env("WISPR_LANGUAGES") || "hi,en")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[a-z]{2}$/.test(s));
}

export function buildWisprContext(input: WisprContextInput): Record<string, unknown> {
  const ctx: Record<string, unknown> = {
    app: { name: "Suraksha", type: "ai" },
    dictionary_context: [...new Set((input.dictionary ?? []).filter(Boolean))].slice(0, 100),
  };
  if (input.userFirstName) ctx.user_first_name = input.userFirstName;
  if (input.userLastName) ctx.user_last_name = input.userLastName;
  if (input.surfaceText) ctx.content_text = input.surfaceText.slice(0, 8000);
  if (input.focused) {
    ctx.textbox_contents = {
      before_text: input.focused.before ?? "",
      selected_text: input.focused.selected ?? "",
      after_text: input.focused.after ?? "",
    };
  }
  if (input.conversation?.length) {
    ctx.conversation = {
      id: "suraksha-voice-agent",
      participants: ["Suraksha"],
      messages: input.conversation.slice(-6),
    };
  }
  return ctx;
}

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { detail?: unknown };
    if (typeof body.detail === "string") return body.detail;
    return JSON.stringify(body);
  } catch {
    return res.statusText || `HTTP ${res.status}`;
  }
}

/** Transcribe one utterance. `wavBase64` must be 16 kHz mono PCM16 WAV. */
export async function transcribe(
  wavBase64: string,
  context: WisprContextInput = {},
  opts: { languages?: string[]; timeoutMs?: number } = {}
): Promise<WisprTranscript> {
  const key = apiKey();
  if (!key) throw new WisprNotConfigured();
  if (!wavBase64) throw new WisprError("No audio data provided", 400);

  const languages = opts.languages ?? wisprLanguages();
  const res = await fetch(`${base()}/api`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      audio: wavBase64,
      ...(languages.length ? { language: languages } : {}),
      context: buildWisprContext(context),
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
  });

  if (!res.ok) {
    const detail = await readError(res);
    const msg =
      res.status === 401
        ? "Wispr Flow rejected the API key (401)."
        : res.status === 413
          ? "Recording too long for Wispr Flow (25 MB / 6 min limit)."
          : `Wispr Flow error ${res.status}: ${detail}`;
    throw new WisprError(msg, res.status);
  }

  const body = (await res.json()) as {
    text?: string;
    detected_language?: string;
    total_time?: number;
  };
  return {
    text: (body.text ?? "").trim(),
    detected_language: body.detected_language ?? null,
    total_time_ms: typeof body.total_time === "number" ? body.total_time : null,
  };
}

/** Mint a client token (JWT) so the browser can stream to Wispr's client_ws. */
export async function mintClientToken(
  clientId: string,
  durationSecs = 900
): Promise<{ access_token: string; expires_in: number; ws_url: string }> {
  const key = apiKey();
  if (!key) throw new WisprNotConfigured();
  const res = await fetch(`${base()}/generate_access_token`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ client_id: clientId, duration_secs: durationSecs }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new WisprError(`Wispr token error ${res.status}: ${await readError(res)}`, res.status);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  return {
    access_token: body.access_token,
    expires_in: body.expires_in,
    ws_url: "wss://platform-api.wisprflow.ai/api/v1/dash/client_ws",
  };
}

/** Best-effort warm-up before a turn; never throws. */
export async function warmup(): Promise<boolean> {
  try {
    const res = await fetch(`${base()}/warmup_dash`, { signal: AbortSignal.timeout(5_000) });
    return res.ok;
  } catch {
    return false;
  }
}
