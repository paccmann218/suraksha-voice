"use client";

import { Mic } from "@/components/ui/Icon";
import { cn } from "@/lib/utils";
import { useVoice } from "./VoiceProvider";

/**
 * The big "speak" control for elders on the check-in and SOS pages. Same
 * pipeline as the dock: mic → Wispr Flow → agent. With hands-free on, the mic
 * reopens by itself after Suraksha finishes speaking.
 */
export function SpeakButton({ hint }: { hint?: string }) {
  const v = useVoice();
  const listening = v.phase === "listening";
  const busy = v.phase === "transcribing" || v.phase === "thinking";
  const noKey = v.status !== null && !v.status.wispr.configured;

  return (
    <div className="panel flex flex-wrap items-center gap-4 p-4">
      <button
        type="button"
        onClick={v.toggleMic}
        disabled={busy}
        className={cn("voice-mic h-16 w-16", listening && "is-listening", noKey && "is-off")}
        style={listening ? { boxShadow: `0 0 0 ${6 + v.level * 18}px oklch(0.56 0.2 27 / 0.18)` } : undefined}
        aria-label={listening ? "Stop listening" : "Speak"}
      >
        <Mic size={30} />
      </button>
      <div className="min-w-0 flex-1">
        <div className="text-[1.05rem] font-semibold text-ink">
          {noKey
            ? "Wispr Flow API key not set"
            : listening
              ? "Listening — speak now…"
              : v.phase === "transcribing"
                ? "Wispr Flow is transcribing…"
                : v.phase === "thinking"
                  ? "Filling the form…"
                  : "Tap and speak · बोलिए"}
        </div>
        <div className="text-[0.85rem] text-ink-faint">
          {noKey
            ? "Dictate into the bar below with the Wispr Flow app instead."
            : hint ?? "Your voice is transcribed by Wispr Flow (Hindi, English or both)."}
        </div>
      </div>
      <label className="flex basis-full cursor-pointer items-center gap-2 border-t border-line pt-3 text-[0.85rem] text-ink-soft">
        <input type="checkbox" checked={v.handsFree} onChange={(e) => v.setHandsFree(e.target.checked)} />
        Hands-free (mic reopens after each answer)
      </label>
    </div>
  );
}
