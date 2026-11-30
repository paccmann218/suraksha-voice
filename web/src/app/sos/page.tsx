"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StateBadge } from "@/components/Badges";
import { EscalationProgress } from "@/components/command/EscalationProgress";
import { LiveTranscript } from "@/components/command/LiveTranscript";
import { Alert, Fall, Phone } from "@/components/ui/Icon";
import { AppNav } from "@/components/ui/AppNav";
import { AppShell, Banner } from "@/components/ui/Shell";
import { SpeakButton } from "@/components/voice/SpeakButton";
import { useAgentSurface, useVoice } from "@/components/voice/VoiceProvider";
import { useSosSocket } from "@/hooks/useSosSocket";
import { fallDetectionSupported, type FallDetectorHandle, requestMotionPermission, startFallDetector } from "@/lib/fallDetector";
import { type ConversationTurn, isActive, type SessionEvent, TRIGGER_LABEL } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function SosPage() {
  const { speakText, status } = useVoice();
  const mountedAt = useRef(Date.now());
  // Speak every new line from Suraksha (including "I'm calling Rahul now" from the chain),
  // then reopen the mic (hands-free) so she can answer without touching anything.
  const onAiTurn = useCallback(
    (t: ConversationTurn, s: SessionEvent) => {
      if (new Date(t.timestamp).getTime() >= mountedAt.current) speakText(t.text, t.language, { thenListen: isActive(s) });
    },
    [speakText]
  );
  const { session, connected, error, clearError, send } = useSosSocket("patient", onAiTurn);
  const active = isActive(session);

  // Phone fall detection
  const [armed, setArmed] = useState(false);
  const [motionNote, setMotionNote] = useState<string | null>(null);
  const [peak, setPeak] = useState(0);
  const detector = useRef<FallDetectorHandle | null>(null);

  const arm = useCallback(async () => {
    if (detector.current) {
      detector.current.stop();
      detector.current = null;
      setArmed(false);
      return;
    }
    if (!fallDetectionSupported() || !(await requestMotionPermission())) {
      setMotionNote("This device has no motion sensor access. Use “Simulate fall”, or wear the watch.");
      return;
    }
    detector.current = startFallDetector(
      () => send({ type: "trigger", trigger_type: "fall_detected" }),
      (m) => setPeak((p) => Math.max(p * 0.98, m))
    );
    setArmed(true);
    setMotionNote(null);
  }, [send]);

  useEffect(() => () => detector.current?.stop(), []);

  // No-response countdown after a fall
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!session.no_response_deadline) return;
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [session.no_response_deadline]);
  const secondsLeft = session.no_response_deadline ? Math.max(0, Math.ceil((new Date(session.no_response_deadline).getTime() - now) / 1000)) : null;

  const actions = useMemo(
    () => ({
      press_help: () => send({ type: "trigger", trigger_type: "manual_tap" }),
      simulate_fall: () => send({ type: "trigger", trigger_type: "simulated_fall" }),
      arm_fall_detection: () => void arm(),
      im_okay: () => send({ type: "patient_text", text: "I'm okay, main theek hoon" }),
      reset_alert: () => send({ type: "reset" }),
    }),
    [send, arm]
  );

  useAgentSurface(
    useMemo(
      () => ({
        title: "Emergency (SOS) page",
        summary: active
          ? `An alert is open (${session.trigger_type ? TRIGGER_LABEL[session.trigger_type] : "alert"}), state ${session.state}. ${session.escalation_chain.map((h) => `${h.contact_name}: ${h.status}`).join(", ")}`
          : `No alert open. Phone fall detection is ${armed ? "armed" : "off"}.`,
        actions: [
          { id: "press_help", label: "Help button — call family now" },
          { id: "simulate_fall", label: "Simulate a fall (demo)" },
          { id: "arm_fall_detection", label: armed ? "Turn off phone fall detection" : "Turn on phone fall detection" },
          { id: "im_okay", label: "Tell Suraksha she is okay" },
          { id: "reset_alert", label: "Close / reset the alert" },
        ],
        onClick: (id: string) => actions[id as keyof typeof actions]?.(),
      }),
      [active, session.trigger_type, session.state, session.escalation_chain, armed, actions]
    )
  );

  return (
    <AppShell>
      <AppNav live={connected} />

      {error && (
        <Banner tone="alert">
          <span className="flex-1">{error.message}</span>
          <button type="button" className="text-ink-faint" onClick={clearError}>
            ×
          </button>
        </Banner>
      )}

      {!active ? (
        <section className="grid gap-5 md:grid-cols-[1.2fr_1fr]">
          <div className="panel flex flex-col items-center gap-5 p-8 text-center">
            <p className="eyebrow m-0 text-alert">If something is wrong</p>
            <button
              type="button"
              data-agent-id="press_help"
              onClick={actions.press_help}
              disabled={!connected}
              className="grid h-44 w-44 place-items-center rounded-full border-0 bg-alert text-white shadow-[0_20px_50px_-15px_oklch(0.56_0.2_27/0.7)] transition-transform hover:scale-[1.02] active:scale-95 disabled:opacity-50"
            >
              <span className="flex flex-col items-center gap-1">
                <Alert size={40} />
                <span className="display text-[1.6rem]">Help</span>
                <span className="text-[0.85rem] opacity-90">मदद</span>
              </span>
            </button>
            <p className="m-0 max-w-[40ch] text-[0.95rem] text-ink-soft">
              Or just say it: <em>“main gir gayi”</em>, <em>“seene mein dard hai”</em>, <em>“help me”</em>. Suraksha answers, asks her first, and
              calls family if she needs them.
            </p>
            {session.state === "resolved" && <span className="chip chip-ok">Last alert resolved</span>}
          </div>

          <div className="flex flex-col gap-4">
            <section className="panel p-5">
              <h2 className="eyebrow m-0 mb-2 flex items-center gap-2 text-ink-faint">
                <Fall size={16} /> Fall detection
              </h2>
              <p className="m-0 text-[0.92rem] text-ink-soft">
                The watch (or this phone) watches for a fall. Suraksha asks out loud first; if she doesn&apos;t answer within{" "}
                {Math.round((status?.fall_no_response_ms ?? 60_000) / 1000)} seconds, family are called.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" data-agent-id="arm_fall_detection" className={cn("btn", armed ? "btn-ok" : "btn-ghost")} onClick={() => void arm()}>
                  {armed ? "Phone fall detection: ON" : "Turn on phone fall detection"}
                </button>
                <button type="button" data-agent-id="simulate_fall" className="btn btn-ghost" onClick={actions.simulate_fall} disabled={!connected}>
                  Simulate a fall
                </button>
              </div>
              {armed && (
                <div className="mt-3">
                  <div className="eyebrow-sm text-ink-faint">Motion (m/s²)</div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-paper-sunk">
                    <div className="h-full bg-alert transition-all" style={{ width: `${Math.min(100, (peak / 30) * 100)}%` }} />
                  </div>
                </div>
              )}
              {motionNote && <p className="m-0 mt-3 text-[0.85rem] text-warn">{motionNote}</p>}
            </section>
            <section className="panel p-5 text-[0.9rem] text-ink-soft">
              <h2 className="eyebrow m-0 mb-2 flex items-center gap-2 text-ink-faint">
                <Phone size={16} /> Who gets called
              </h2>
              Family in order, then the neighbour — one at a time, until someone says they&apos;re going (press 1 on the call, reply YES, or
              tap the link). Edit the list on the{" "}
              <Link href="/profile" className="text-alert">
                profile
              </Link>{" "}
              page.
            </section>
          </div>
        </section>
      ) : (
        <section className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
          <div className="flex min-h-[420px] flex-col gap-4">
            <div className="panel flex flex-wrap items-center justify-between gap-3 p-5">
              <div>
                <p className="eyebrow m-0 text-alert">{session.trigger_type ? TRIGGER_LABEL[session.trigger_type] : "Alert"}</p>
                <h1 className="display m-0 mt-1 text-[1.6rem] text-ink">Suraksha is with her</h1>
              </div>
              <StateBadge state={session.state} live />
            </div>
            {secondsLeft !== null && (
              <Banner tone="warn">
                No answer yet — family will be called in <strong className="tnum">{secondsLeft}s</strong> unless she replies.
              </Banner>
            )}
            <SpeakButton hint="Tell Suraksha how you are — Wispr Flow transcribes it. Silence after a fall calls family." />
            <LiveTranscript turns={session.transcript} active={active} />
            <div className="flex flex-wrap gap-2">
              <button type="button" data-agent-id="im_okay" className="btn btn-ok" onClick={actions.im_okay}>
                I&apos;m okay · मैं ठीक हूँ
              </button>
              <button type="button" className="btn btn-alert" onClick={() => send({ type: "patient_text", text: "Main uth nahi pa rahi, I can't get up" })}>
                I can&apos;t get up · उठ नहीं पा रही
              </button>
              <button type="button" data-agent-id="reset_alert" className="btn btn-ghost" onClick={actions.reset_alert}>
                Close alert
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-4">
            <EscalationProgress chain={session.escalation_chain} />
            <Link href="/command" className="btn btn-ghost no-underline">
              Open the family&apos;s live view
            </Link>
          </div>
        </section>
      )}
    </AppShell>
  );
}
