"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, type StatusInfo } from "@/lib/runtime";
import { cleanPath } from "@/lib/utils";
import { type RecorderHandle, startRecorder } from "@/lib/voice/recorder";
import { speak, stopSpeaking } from "@/lib/voice/speak";
import { warmup, type WisprContext, WisprStream } from "@/lib/voice/wisprClient";

// ── What a page tells the agent about itself ─────────────────────────────
export interface AgentField {
  id: string;
  label: string;
  type: "choice" | "number" | "text";
  options?: string[];
  min?: number;
  max?: number;
  value?: string | number | null;
}

export interface AgentAction {
  id: string;
  label: string;
  hint?: string;
}

export interface AgentSurface {
  title: string;
  summary?: string;
  fields?: AgentField[];
  actions?: AgentAction[];
  onSetField?: (id: string, value: string | number) => void;
  onClick?: (id: string) => void;
}

// ── What the agent sends back ────────────────────────────────────────────
export type UiAction = { type: "navigate"; route: string } | { type: "set_field"; id: string; value: string | number } | { type: "click"; id: string };

export type Effect =
  | { type: "sos_started"; session_id: string }
  | { type: "checkin_started" }
  | { type: "checkin_updated"; changed: string[] }
  | { type: "checkin_submitted"; risk: string }
  | { type: "call" | "message"; contact_id: string; contact_name: string; ok: boolean; simulated: boolean; detail: string };

export interface AgentReply {
  say: string;
  language: string;
  ui_actions: UiAction[];
  effects: Effect[];
  handled_by: "safety" | "sos" | "checkin" | "navigator" | "basic";
  speak: boolean;
  notice?: string;
}

export type UtteranceSource = "wispr_api" | "wispr_dictation" | "typed";
export type Phase = "idle" | "listening" | "transcribing" | "thinking";

interface VoiceCtx {
  status: StatusInfo | null;
  statusError: string | null;
  phase: Phase;
  level: number;
  heard: { text: string; source: UtteranceSource; via?: string; ms?: number } | null;
  reply: AgentReply | null;
  error: string | null;
  notice: string | null;
  /** After Suraksha speaks on the check-in / SOS pages, reopen the mic automatically. */
  handsFree: boolean;
  setHandsFree: (v: boolean) => void;
  toggleMic: () => void;
  submit: (text: string, source: UtteranceSource, detectedLanguage?: string | null) => Promise<void>;
  speakText: (text: string, lang?: string, opts?: { thenListen?: boolean }) => void;
  setSurface: (s: AgentSurface | null) => void;
  dismiss: () => void;
}

const Ctx = createContext<VoiceCtx | null>(null);

export function useVoice(): VoiceCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useVoice outside VoiceProvider");
  return v;
}

/** Register what this page shows and how the agent can act on it. */
export function useAgentSurface(surface: AgentSurface | null): void {
  const { setSurface } = useVoice();
  const ref = useRef(surface);
  ref.current = surface;
  useEffect(() => {
    setSurface(ref.current);
  });
  useEffect(() => () => setSurface(null), [setSurface]);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function touch(id: string): void {
  const el = document.querySelector<HTMLElement>(`[data-agent-id="${CSS.escape(id)}"]`);
  if (!el) return;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.classList.remove("agent-touch");
  void el.offsetWidth;
  el.classList.add("agent-touch");
  window.setTimeout(() => el.classList.remove("agent-touch"), 1600);
}

function surfaceText(s: AgentSurface | null, route: string): string {
  if (!s) return `Page ${route}`;
  const fields = (s.fields ?? []).map((f) => `${f.label}: ${f.value ?? "empty"}`).join("; ");
  return [s.title, s.summary, fields ? `Form: ${fields}` : ""].filter(Boolean).join(". ").slice(0, 6000);
}

export function VoiceProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = cleanPath(usePathname());
  const [status, setStatus] = useState<StatusInfo | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState<VoiceCtx["heard"]>(null);
  const [reply, setReply] = useState<AgentReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const surfaceRef = useRef<AgentSurface | null>(null);
  const historyRef = useRef<Array<{ role: "user" | "assistant"; content: string }>>([]);
  const recRef = useRef<RecorderHandle | null>(null);
  const streamRef = useRef<WisprStream | null>(null);
  const focusedRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const phaseRef = useRef<Phase>("idle");
  phaseRef.current = phase;
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const statusRef = useRef<StatusInfo | null>(null);
  statusRef.current = status;
  const [handsFree, setHandsFreeState] = useState(true);
  const handsFreeRef = useRef(true);
  handsFreeRef.current = handsFree;
  useEffect(() => {
    try {
      if (localStorage.getItem("suraksha.handsFree") === "0") setHandsFreeState(false);
    } catch {
      /* storage unavailable */
    }
  }, []);
  const setHandsFree = useCallback((v: boolean) => {
    setHandsFreeState(v);
    try {
      localStorage.setItem("suraksha.handsFree", v ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  }, []);

  const setSurface = useCallback((s: AgentSurface | null) => {
    surfaceRef.current = s;
  }, []);

  // Which keys are set (Wispr / AI / Twilio)
  useEffect(() => {
    let alive = true;
    const load = () =>
      api<StatusInfo>("/api/status")
        .then((s) => {
          if (!alive) return;
          setStatus(s);
          setStatusError(null);
        })
        .catch((e: Error) => alive && setStatusError(e.message));
    void load();
    const t = window.setInterval(load, 30_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);

  // Remember the last page field she focused (for Wispr textbox context)
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const el = e.target as HTMLElement;
      if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && !el.closest("[data-voice-dock]")) {
        focusedRef.current = el;
      }
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, []);

  const wisprContext = useCallback((): WisprContext => {
    const f = focusedRef.current;
    let focused: WisprContext["focused"];
    if (f && document.body.contains(f) && typeof f.value === "string") {
      const a = f.selectionStart ?? f.value.length;
      const b = f.selectionEnd ?? a;
      focused = { before: f.value.slice(0, a), selected: f.value.slice(a, b), after: f.value.slice(b) };
    }
    return { surface_text: surfaceText(surfaceRef.current, pathRef.current), focused, conversation: historyRef.current.slice(-6) };
  }, []);

  const surfacePayload = useCallback(() => {
    const s = surfaceRef.current;
    return {
      route: pathRef.current,
      title: s?.title ?? document.title,
      summary: s?.summary,
      fields: s?.fields ?? [],
      actions: s?.actions ?? [],
    };
  }, []);

  const runActions = useCallback(
    async (actions: UiAction[]) => {
      for (const a of actions) {
        if (a.type === "navigate") {
          if (a.route !== pathRef.current) router.push(a.route);
          await sleep(350);
          continue;
        }
        touch(a.id);
        await sleep(380);
        const s = surfaceRef.current;
        if (a.type === "set_field") s?.onSetField?.(a.id, a.value);
        else s?.onClick?.(a.id);
        await sleep(160);
      }
    },
    [router]
  );

  // startListening is defined below; speech callbacks reach it through this ref.
  const startRef = useRef<() => void>(() => undefined);

  /**
   * Speak a line. With `thenListen` and hands-free on, the mic reopens when
   * the line ends, so a check-in or an SOS is a spoken conversation with no taps.
   */
  const speakText = useCallback((text: string, lang = "en-IN", opts?: { thenListen?: boolean }) => {
    speak(text, lang, {
      onEnd: () => {
        if (!opts?.thenListen || !handsFreeRef.current || !statusRef.current?.wispr.configured) return;
        if (phaseRef.current !== "idle" || document.hidden) return;
        window.setTimeout(() => startRef.current(), 250);
      },
    });
  }, []);

  const handleReply = useCallback(
    async (r: AgentReply, said: string) => {
      historyRef.current = [...historyRef.current, { role: "user" as const, content: said }, ...(r.say ? [{ role: "assistant" as const, content: r.say }] : [])].slice(-12);
      setReply(r);
      if (r.notice) setNotice(r.notice);
      // SOS and check-in pages speak (and re-open the mic) from their live socket.
      if (r.speak && r.say) speakText(r.say, r.language);
      await runActions(r.ui_actions);
    },
    [runActions, speakText]
  );

  /** Text that didn't come through the mic: the Wispr Flow app dictation bar, or typing. */
  const submit = useCallback(
    async (text: string, source: UtteranceSource, detectedLanguage?: string | null) => {
      const clean = text.trim();
      if (!clean) return;
      setError(null);
      setNotice(null);
      setHeard((h) => (h && h.text === clean ? h : { text: clean, source }));
      setPhase("thinking");
      try {
        const r = await api<AgentReply>("/api/agent/turn", {
          body: { text: clean, source, detected_language: detectedLanguage ?? null, conversation: historyRef.current.slice(-8), surface: surfacePayload() },
        });
        await handleReply(r, clean);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "Something went wrong.");
      } finally {
        setPhase("idle");
      }
    },
    [handleReply, surfacePayload]
  );

  const stopListening = useCallback(async () => {
    const rec = recRef.current;
    if (!rec) return;
    recRef.current = null;
    setLevel(0);
    setPhase("transcribing");
    const stream = streamRef.current;
    streamRef.current = null;
    try {
      const recording = await rec.stop();
      if (!recording.heardSpeech || recording.durationMs < 400) {
        stream?.abort();
        setNotice("I didn't hear anything — tap the mic and speak, or dictate into the bar.");
        setPhase("idle");
        return;
      }
      const t0 = performance.now();

      // Streaming: Wispr already has the audio — take its text and hand it to the agent.
      if (stream && !stream.failed) {
        const streamed = await stream.finish().catch(() => null);
        if (streamed?.text) {
          setHeard({ text: streamed.text, source: "wispr_api", via: "stream", ms: Math.round(performance.now() - t0) });
          await submit(streamed.text, "wispr_api", streamed.detected_language);
          return;
        }
      }

      // REST: one round trip — audio → Wispr Flow (with page context) → agent → reply.
      const ctx = wisprContext();
      const out = await api<{ transcript: { text: string; detected_language: string | null }; wispr_ms: number; reply: AgentReply | null }>("/api/voice/turn", {
        body: { audio_base64: recording.wavBase64, ...ctx, conversation: historyRef.current.slice(-8), surface: surfacePayload() },
      });
      if (!out.transcript.text) {
        setNotice("Wispr Flow didn't catch any words. Please try again.");
        setPhase("idle");
        return;
      }
      setHeard({ text: out.transcript.text, source: "wispr_api", via: "rest", ms: out.wispr_ms });
      setPhase("thinking");
      if (out.reply) await handleReply(out.reply, out.transcript.text);
      setPhase("idle");
    } catch (e) {
      const err = e as ApiError;
      setError(err.code === "wispr_key_not_set" ? "Wispr Flow API key not set — dictate into the bar with the Wispr Flow app instead." : err.message || "Transcription failed.");
      setPhase("idle");
    }
  }, [submit, handleReply, wisprContext, surfacePayload]);

  const startListening = useCallback(async () => {
    if (phaseRef.current !== "idle" || recRef.current) return;
    stopSpeaking();
    setError(null);
    setNotice(null);
    const st = statusRef.current;
    if (st && !st.wispr.configured) {
      setNotice("Wispr Flow API key not set. Use the Wispr Flow app to dictate into the bar (or type).");
      document.querySelector<HTMLTextAreaElement>("[data-dictation-bar]")?.focus();
      return;
    }
    warmup();
    try {
      let stream: WisprStream | null = null;
      if (st?.wispr.mode === "stream") {
        stream = await WisprStream.open(wisprContext(), st.wispr.languages).catch(() => null);
      }
      streamRef.current = stream;
      const rec = await startRecorder({
        onLevel: (rms) => setLevel(Math.min(1, rms * 8)),
        onSilence: () => void stopListening(),
        onPacket: stream ? (p, v) => stream!.push(p, v) : undefined,
      });
      recRef.current = rec;
      setPhase("listening");
      window.setTimeout(() => {
        if (recRef.current === rec) void stopListening();
      }, 20_000);
    } catch (e) {
      setError((e as Error).name === "NotAllowedError" ? "Microphone permission was blocked. Allow it in the address bar, or dictate into the bar." : `Microphone unavailable: ${(e as Error).message}`);
      setPhase("idle");
    }
  }, [stopListening, wisprContext]);
  startRef.current = () => void startListening();

  const toggleMic = useCallback(() => {
    if (phaseRef.current === "listening") void stopListening();
    else if (phaseRef.current === "idle") void startListening();
  }, [startListening, stopListening]);

  const dismiss = useCallback(() => {
    setReply(null);
    setHeard(null);
    setError(null);
    setNotice(null);
  }, []);

  const value = useMemo<VoiceCtx>(
    () => ({ status, statusError, phase, level, heard, reply, error, notice, handsFree, setHandsFree, toggleMic, submit, speakText, setSurface, dismiss }),
    [status, statusError, phase, level, heard, reply, error, notice, handsFree, setHandsFree, toggleMic, submit, speakText, setSurface, dismiss]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
