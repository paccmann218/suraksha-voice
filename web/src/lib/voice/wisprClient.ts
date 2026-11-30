import { api } from "@/lib/runtime";

/**
 * Wispr Flow speech-to-text from the browser.
 *
 * REST (default): the browser records a 16 kHz WAV and the API forwards it to
 * Wispr with the page context (what's on screen, the focused field, the last
 * few turns, and the household's names/medicines as dictionary words).
 *
 * Streaming (WISPR_MODE=stream): the API mints a short-lived client token and
 * the browser streams 1-second packets straight to Wispr's client WebSocket,
 * so the text is ready the moment she stops. Any failure falls back to REST.
 */

export interface WisprContext {
  surface_text?: string;
  focused?: { before?: string; selected?: string; after?: string };
  conversation?: Array<{ role: "user" | "assistant"; content: string }>;
}

export interface WisprResult {
  text: string;
  detected_language: string | null;
  total_time_ms: number | null;
  via: "rest" | "stream";
}

export async function transcribeRest(wavBase64: string, ctx: WisprContext): Promise<WisprResult> {
  const r = await api<{ text: string; detected_language: string | null; total_time_ms: number | null }>("/api/voice/transcribe", {
    body: { audio_base64: wavBase64, ...ctx },
  });
  return { ...r, via: "rest" };
}

export function warmup(): void {
  void api("/api/voice/warmup", { body: {} }).catch(() => undefined);
}

/** A live Wispr client-WebSocket session fed with packets from the recorder. */
export class WisprStream {
  private ws: WebSocket | null = null;
  private position = 0;
  private pending: Array<{ packet: string; volume: number }> = [];
  private authed = false;
  private finalText: Promise<WisprResult>;
  private resolveFinal!: (r: WisprResult) => void;
  private rejectFinal!: (e: Error) => void;
  failed = false;

  private constructor() {
    this.finalText = new Promise((res, rej) => {
      this.resolveFinal = res;
      this.rejectFinal = rej;
    });
    this.finalText.catch(() => undefined);
  }

  static async open(ctx: WisprContext, languages: string[], userFirstName?: string): Promise<WisprStream> {
    const s = new WisprStream();
    const token = await api<{ access_token: string; ws_url: string; dictionary: string[] }>("/api/voice/token", { body: {} });
    const ws = new WebSocket(`${token.ws_url}?client_key=${encodeURIComponent(`Bearer ${token.access_token}`)}`);
    s.ws = ws;
    let latest = "";
    let lang: string | null = null;
    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: "auth",
          access_token: token.access_token,
          language: languages,
          context: {
            app: { name: "Suraksha", type: "ai" },
            dictionary_context: token.dictionary,
            user_first_name: userFirstName,
            content_text: ctx.surface_text,
            textbox_contents: ctx.focused
              ? { before_text: ctx.focused.before ?? "", selected_text: ctx.focused.selected ?? "", after_text: ctx.focused.after ?? "" }
              : undefined,
            conversation: ctx.conversation?.length ? { id: "suraksha-voice-agent", participants: ["Suraksha"], messages: ctx.conversation.slice(-6) } : undefined,
          },
        })
      );
    };
    ws.onmessage = (ev) => {
      let msg: { status?: string; final?: boolean; body?: { text?: string; detected_language?: string } };
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (msg.status === "auth") {
        s.authed = true;
        for (const p of s.pending.splice(0)) s.sendPacket(p.packet, p.volume);
      } else if (msg.status === "text") {
        latest = msg.body?.text ?? latest;
        lang = msg.body?.detected_language ?? lang;
        if (msg.final) s.resolveFinal({ text: latest.trim(), detected_language: lang, total_time_ms: null, via: "stream" });
      } else if (msg.status === "error") {
        s.failed = true;
        s.rejectFinal(new Error("Wispr stream error"));
      }
    };
    ws.onerror = () => {
      s.failed = true;
      s.rejectFinal(new Error("Wispr stream connection failed"));
    };
    ws.onclose = () => {
      // Some servers close right after the last text frame; take what we have.
      if (latest) s.resolveFinal({ text: latest.trim(), detected_language: lang, total_time_ms: null, via: "stream" });
      else s.rejectFinal(new Error("Wispr stream closed without text"));
    };
    return s;
  }

  push(packet: string, volume: number): void {
    if (this.failed) return;
    if (!this.authed) this.pending.push({ packet, volume });
    else this.sendPacket(packet, volume);
  }

  private sendPacket(packet: string, volume: number): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        type: "append",
        position: this.position,
        audio_packets: { packets: [packet], volumes: [volume], packet_duration: 1, audio_encoding: "wav", byte_encoding: "base64" },
      })
    );
    this.position += 1;
  }

  /** Commit and wait (bounded) for the final text. */
  async finish(timeoutMs = 8000): Promise<WisprResult> {
    if (this.ws?.readyState === WebSocket.OPEN && this.authed) {
      this.ws.send(JSON.stringify({ type: "commit", total_packets: this.position }));
    } else {
      this.failed = true;
    }
    const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("Wispr stream timeout")), timeoutMs));
    try {
      return await Promise.race([this.finalText, timeout]);
    } finally {
      try {
        this.ws?.close();
      } catch {
        /* closed */
      }
    }
  }

  abort(): void {
    this.failed = true;
    try {
      this.ws?.close();
    } catch {
      /* closed */
    }
  }
}
