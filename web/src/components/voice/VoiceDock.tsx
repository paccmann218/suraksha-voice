"use client";

import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { WisprMark } from "@/components/brand/WisprFlow";
import { Mic } from "@/components/ui/Icon";
import { cleanPath, cn } from "@/lib/utils";
import { type Effect, type UtteranceSource, useVoice } from "./VoiceProvider";

function effectLabel(e: Effect): { text: string; tone: "ok" | "warn" | "alert" | "" } {
  switch (e.type) {
    case "sos_started":
      return { text: "Emergency alert opened", tone: "alert" };
    case "checkin_started":
      return { text: "Check-in started", tone: "ok" };
    case "checkin_updated":
      return { text: `Filled ${e.changed.length} field${e.changed.length === 1 ? "" : "s"}`, tone: "ok" };
    case "checkin_submitted":
      return { text: `Check-in saved · ${e.risk}`, tone: e.risk === "red" ? "alert" : e.risk === "amber" ? "warn" : "ok" };
    case "call":
    case "message": {
      const what = e.type === "call" ? "Call" : "Message";
      if (!e.ok) return { text: `${what} to ${e.contact_name} failed: ${e.detail}`, tone: "alert" };
      return { text: `${what} to ${e.contact_name}${e.simulated ? ` · simulated (${e.detail})` : " · sent"}`, tone: e.simulated ? "warn" : "ok" };
    }
  }
}

const SOURCE_LABEL: Record<UtteranceSource, string> = {
  wispr_api: "Heard via Wispr Flow API",
  wispr_dictation: "Dictated with Wispr Flow",
  typed: "Typed",
};

/** Always-on voice control: mic (Wispr Flow API) + a dictation bar the Wispr Flow app types into. */
export function VoiceDock() {
  const v = useVoice();
  // The 3D world has its own controls along the bottom, and typing here would walk her around.
  const hidden = cleanPath(usePathname()).startsWith("/explore");
  const [text, setText] = useState("");
  const [open, setOpen] = useState(true);
  const sourceRef = useRef<UtteranceSource>("typed");
  const timer = useRef<number | undefined>(undefined);
  const barRef = useRef<HTMLTextAreaElement>(null);
  const prevLen = useRef(0);

  const send = (source?: UtteranceSource) => {
    window.clearTimeout(timer.current);
    const t = text.trim();
    if (!t || v.phase === "thinking") return;
    setText("");
    prevLen.current = 0;
    setOpen(true);
    void v.submit(t, source ?? sourceRef.current);
    sourceRef.current = "typed";
  };

  // A burst of several characters in one input event is the Wispr Flow app
  // (or any dictation keyboard) pasting a finished phrase: auto-send after a pause.
  const onChange = (value: string) => {
    const grew = value.length - prevLen.current;
    prevLen.current = value.length;
    setText(value);
    window.clearTimeout(timer.current);
    if (grew >= 3) {
      sourceRef.current = "wispr_dictation";
      timer.current = window.setTimeout(() => {
        barRef.current?.form?.requestSubmit();
      }, 1300);
    }
  };

  useEffect(() => {
    if (hidden) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
      if (e.key === "/" && !typing) {
        e.preventDefault();
        barRef.current?.focus();
      }
      if (e.altKey && (e.key === "m" || e.key === "M")) {
        e.preventDefault();
        v.toggleMic();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [v, hidden]);

  if (hidden) return null;

  const listening = v.phase === "listening";
  const busy = v.phase === "transcribing" || v.phase === "thinking";
  const s = v.status;
  const hasCard = open && (v.heard || v.reply || v.error || v.notice || busy);

  return (
    <div data-voice-dock className="pointer-events-none fixed inset-x-0 bottom-0 z-50 px-3 pb-3 md:px-6 md:pb-5">
      <div className="pointer-events-auto mx-auto flex max-w-3xl flex-col gap-2">
        {hasCard && (
          <div className="voice-card" role="status" aria-live="polite">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-2">
                {busy && (
                  <div className="eyebrow-sm flex items-center gap-2 text-ink-faint">
                    <span className="voice-dots" aria-hidden>
                      <i />
                      <i />
                      <i />
                    </span>
                    {v.phase === "transcribing" ? (
                      <span className="inline-flex items-center gap-1.5">
                        <WisprMark size={14} /> Transcribing with Wispr Flow…
                      </span>
                    ) : (
                      "Working on it…"
                    )}
                  </div>
                )}
                {v.heard && (
                  <div>
                    <div className="eyebrow-sm text-ink-faint">
                      {SOURCE_LABEL[v.heard.source]}
                      {v.heard.via === "stream" ? " · streaming" : ""}
                      {v.heard.ms ? ` · ${v.heard.ms} ms` : ""}
                    </div>
                    <p className="m-0 mt-0.5 text-[0.95rem] text-ink">“{v.heard.text}”</p>
                  </div>
                )}
                {v.reply?.say && (
                  <div>
                    <div className="eyebrow-sm text-alert">Suraksha</div>
                    <p className="m-0 mt-0.5 text-[0.95rem] leading-snug text-ink">{v.reply.say}</p>
                  </div>
                )}
                {v.reply && (v.reply.effects.length > 0 || v.reply.ui_actions.length > 0) && (
                  <div className="flex flex-wrap gap-1.5">
                    {v.reply.ui_actions.map((a, i) => (
                      <span key={`a${i}`} className="chip">
                        {a.type === "navigate" ? `Opened ${a.route}` : a.type === "set_field" ? `Set ${a.id} = ${a.value}` : `Pressed ${a.id}`}
                      </span>
                    ))}
                    {v.reply.effects.map((e, i) => {
                      const l = effectLabel(e);
                      return (
                        <span key={`e${i}`} className={cn("chip", l.tone && `chip-${l.tone}`)}>
                          {l.text}
                        </span>
                      );
                    })}
                  </div>
                )}
                {v.notice && <p className="m-0 text-[0.85rem] text-warn">{v.notice}</p>}
                {v.error && <p className="m-0 text-[0.85rem] text-alert">{v.error}</p>}
              </div>
              <button type="button" className="voice-x" aria-label="Hide" onClick={() => (busy ? setOpen(false) : v.dismiss())}>
                ×
              </button>
            </div>
          </div>
        )}

        {s && !s.wispr.configured && !hasCard && (
          <div className="voice-card py-2.5 text-[0.86rem] text-ink-soft">
            <WisprMark size={16} className="mr-1.5 align-[-3px]" />
            <strong className="text-ink">Talk to it with Wispr Flow:</strong> click the bar below, hold your Wispr Flow shortcut and speak —
            e.g. <em>“BP ki goli le li, par chakkar aaya”</em>. It sends by itself.
            {!s.llm.configured && <span className="text-ink-faint"> (No AI key: basic Hindi/English understanding.)</span>}
          </div>
        )}

        <form
          className="voice-bar"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <button
            type="button"
            onClick={v.toggleMic}
            disabled={busy}
            className={cn("voice-mic", listening && "is-listening", s && !s.wispr.configured && "is-off")}
            style={listening ? { boxShadow: `0 0 0 ${4 + v.level * 14}px oklch(0.56 0.2 27 / 0.18)` } : undefined}
            aria-label={listening ? "Stop listening" : "Speak (Wispr Flow)"}
            title={s && !s.wispr.configured ? "Wispr Flow API key not set" : "Speak (Alt+M)"}
          >
            <Mic size={26} />
          </button>

          <div className="min-w-0 flex-1">
            <textarea
              ref={barRef}
              data-dictation-bar
              rows={1}
              value={text}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder={listening ? "Listening… speak now" : "Dictate with Wispr Flow or type — “BP ki goli le li”"}
              className="voice-input"
              aria-label="Dictate or type a command"
            />
            <div className="mt-1 flex flex-wrap items-center gap-1.5 px-1">
              <KeyChip icon={<WisprMark size={12} />} on={Boolean(s?.wispr.configured)} label={s?.wispr.configured ? `Wispr Flow API${s.wispr.mode === "stream" ? " · stream" : ""}` : "Wispr key not set"} />
              <KeyChip on={Boolean(s?.llm.configured)} label={s?.llm.configured ? `AI · ${s.llm.provider}` : "AI key not set"} />
              <KeyChip on={s?.escalation.mode === "live"} label={s?.escalation.mode === "live" ? "Calls live" : "Calls simulated"} warn />
              {v.statusError && <span className="chip chip-alert">Server unreachable</span>}
              <span className="eyebrow-sm ml-auto hidden text-ink-faint md:inline">“/” to dictate · Alt+M mic</span>
            </div>
          </div>

          <button type="submit" className="voice-send" disabled={!text.trim() || busy} aria-label="Send">
            ↵
          </button>
        </form>
      </div>
    </div>
  );
}

function KeyChip({ on, label, warn, icon }: { on: boolean; label: string; warn?: boolean; icon?: ReactNode }) {
  return (
    <span className={cn("chip px-2 py-0.5 text-[0.68rem]", on ? "chip-ok" : warn ? "chip-warn" : "")}>
      {icon ?? <span className={cn("h-1.5 w-1.5 rounded-full", on ? "bg-ok" : warn ? "bg-warn" : "bg-ink-faint")} />}
      {label}
    </span>
  );
}
