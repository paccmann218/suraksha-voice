"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { SpeakButton } from "@/components/voice/SpeakButton";
import { useAgentSurface, useVoice } from "@/components/voice/VoiceProvider";
import { AppNav } from "@/components/ui/AppNav";
import { AppShell, Banner } from "@/components/ui/Shell";
import { Check, Mic, Phone, Pill, Watch } from "@/components/ui/Icon";
import { useCareSocket } from "@/hooks/useCareSocket";
import { RISK_LABEL, type CareTurn, type CheckinSession, type FieldValue, type FormField } from "@/lib/careTypes";
import { api, ApiError } from "@/lib/runtime";
import { cn, formatClock } from "@/lib/utils";

const GROUPS: Array<{ id: FormField["group"]; title: string; hi: string }> = [
  { id: "medicines", title: "Medicines today", hi: "आज की दवाइयाँ" },
  { id: "symptoms", title: "How she feels", hi: "तबीयत" },
  { id: "readings", title: "Readings (optional)", hi: "रीडिंग" },
  { id: "day", title: "Her day", hi: "दिन" },
  { id: "notes", title: "In her words", hi: "उनके शब्दों में" },
];

/** Every spoken path is transcribed by Wispr Flow; only "tap" is not speech. */
const PROV_LABEL = {
  voice: "voice · Wispr Flow",
  dictation: "Wispr Flow app",
  watch: "watch · Wispr Flow",
  phone: "phone call · Wispr Flow",
  tap: "tap",
} as const;

const TURN_SOURCE: Record<string, string> = {
  voice: "Wispr Flow",
  dictation: "Wispr Flow app",
  watch: "watch → Wispr Flow",
  phone: "phone call → Wispr Flow",
  typed: "typed",
};

function tone(field: FormField, value: string): "ok" | "warn" | "alert" | "" {
  if (["missed", "severe", "high", "discharge", "skipped", "poor"].includes(value)) return "alert";
  if (["mild", "redness", "less", "ok"].includes(value)) return "warn";
  if (["taken", "none", "good", "normal", "fine"].includes(value)) return "ok";
  return "";
}

export default function CheckinPage() {
  const { speakText, status } = useVoice();
  // Speak lines for the conversation held here (not the watch's or a phone call's),
  // and reopen the mic afterwards while the form is still open.
  const onAgentTurn = useCallback(
    (t: CareTurn, s: CheckinSession | null) => {
      if (t.channel === "phone" || t.channel === "watch") return;
      speakText(t.text, t.language, { thenListen: s?.status === "active" });
    },
    [speakText]
  );
  const { session, connected, error, send } = useCareSocket("patient", onAgentTurn);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [phoneNote, setPhoneNote] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const onPhone = session?.transcript.at(-1)?.channel === "phone" || session?.transcript.at(-1)?.source === "phone";

  const callHerPhone = useCallback(async () => {
    setPhoneNote(null);
    try {
      await api("/api/care/phone-checkin", { body: {} });
      setPhoneNote({ tone: "ok", text: "Calling her phone. Each answer she says is recorded, transcribed by Wispr Flow, and fills this form live." });
    } catch (e) {
      setPhoneNote({ tone: "warn", text: e instanceof ApiError ? e.message : "Could not start the call." });
    }
  }, []);

  const fields = session?.fields ?? [];
  const values = session?.values ?? {};
  const required = fields.filter((f) => f.required);
  const answered = required.filter((f) => values[f.id] !== null && values[f.id] !== undefined).length;
  const active = session?.status === "active";

  const setField = useCallback((id: string, value: FieldValue) => send({ type: "set_field", id, value }), [send]);

  useAgentSurface(
    useMemo(
      () =>
        session
          ? {
              title: "Daily health check-in form",
              summary: active
                ? `Check-in in progress: ${answered} of ${required.length} required answers filled.${session.awaiting_confirmation ? " Waiting for her to confirm saving." : ""}`
                : session.status === "submitted"
                  ? `Today's check-in was saved: ${session.result?.risk}.`
                  : "No check-in in progress yet.",
              fields: fields.map((f) => ({
                id: f.id,
                label: f.label,
                type: f.type,
                options: f.options?.map((o) => o.value),
                min: f.min,
                max: f.max,
                value: values[f.id] ?? null,
              })),
              actions: [
                { id: "start_checkin", label: "Start today's check-in" },
                { id: "save_checkin", label: "Save the check-in" },
                { id: "cancel_checkin", label: "Discard the check-in" },
                { id: "phone_checkin", label: "Call her phone and do the check-in on the call" },
              ],
              onSetField: (id, value) => setField(id, value),
              onClick: (id) => {
                if (id === "start_checkin") send({ type: "start_checkin" });
                if (id === "save_checkin") send({ type: "finish_checkin" });
                if (id === "cancel_checkin") send({ type: "cancel_checkin" });
                if (id === "phone_checkin") void callHerPhone();
              },
            }
          : null,
      [session, active, answered, required.length, fields, values, setField, send, callHerPhone]
    )
  );

  return (
    <AppShell>
      <AppNav live={connected} />

      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow m-0 text-alert">Today · by voice</p>
          <h1 className="display m-0 mt-2 text-[clamp(1.7rem,3.6vw,2.4rem)] text-ink">Daily health check-in</h1>
          <p className="m-0 mt-2 max-w-[58ch] text-[0.98rem] leading-relaxed text-ink-soft">
            The form a nurse would fill on a call, filled while she talks. Tap the mic (or dictate with Wispr Flow) and say it the way she
            would: <em>“BP ki goli le li, par uthte hi chakkar aaya.”</em>
          </p>
        </div>
        {active && (
          <div className="text-right">
            <div className="tnum text-[1.6rem] font-semibold text-ink">
              {answered}/{required.length}
            </div>
            <div className="eyebrow-sm text-ink-faint">answers filled</div>
          </div>
        )}
      </section>

      {error && <Banner tone={error.code === "wispr_key_not_set" ? "warn" : "alert"}>{error.message}</Banner>}
      {phoneNote && <Banner tone={phoneNote.tone}>{phoneNote.text}</Banner>}
      {active && onPhone && (
        <Banner tone="calm">
          <Phone size={16} /> On a phone call with her — her spoken answers are recorded, transcribed by Wispr Flow, and filled in here.
        </Banner>
      )}

      {!session ? (
        <div className="panel p-8 text-center text-ink-faint">Connecting…</div>
      ) : session.status === "idle" ? (
        <section className="panel flex flex-col items-center gap-4 p-10 text-center">
          <span className="icon-well bg-alert-wash text-alert">
            <Mic size={28} />
          </span>
          <p className="m-0 max-w-[44ch] text-ink-soft">
            Say <strong>“start my check-in”</strong> or press the button. Suraksha asks one thing at a time, in Hindi or English, and
            fills the form as she answers.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" data-agent-id="start_checkin" className="btn btn-primary btn-lg" onClick={() => send({ type: "start_checkin" })}>
              Start today&apos;s check-in
            </button>
            <button type="button" data-agent-id="phone_checkin" className="btn btn-ghost btn-lg" onClick={() => void callHerPhone()}>
              <Phone size={18} /> Call her phone instead
            </button>
          </div>
          <p className="m-0 max-w-[52ch] text-[0.85rem] text-ink-faint">
            No smartphone? Suraksha calls her ordinary phone and asks the same questions; every answer is transcribed by Wispr Flow and
            fills this form live.
            {status && !status.phone_checkin.ready && <> Needs: {status.phone_checkin.missing.join(", ")}.</>}
          </p>
        </section>
      ) : session.status === "submitted" && session.result ? (
        <ResultCard
          risk={session.result.risk}
          reasons={session.result.reasons}
          source={session.result.source}
          onAgain={() => send({ type: "cancel_checkin" })}
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
          <div className="flex flex-col gap-4">
            {!onPhone && <SpeakButton hint="Answer out loud — one sentence can fill several fields. Wispr Flow transcribes it." />}
            {GROUPS.map((g) => {
              const gf = fields.filter((f) => f.group === g.id);
              if (!gf.length) return null;
              return (
                <section key={g.id} className="panel p-5">
                  <h2 className="eyebrow m-0 mb-3 flex items-center gap-2 text-ink-faint">
                    {g.id === "medicines" && <Pill size={16} />}
                    {g.title} <span className="font-normal normal-case tracking-normal">· {g.hi}</span>
                  </h2>
                  <div className="flex flex-col gap-3.5">
                    {gf.map((f) => {
                      const v = values[f.id];
                      const prov = session.provenance[f.id];
                      const fresh = session.last_changed.includes(f.id);
                      const asked = session.asking === f.id && v == null;
                      return (
                        <div
                          key={f.id}
                          data-agent-id={f.id}
                          className={cn("rounded-[12px] px-2 py-1.5", fresh && "field-filled", asked && "ring-2 ring-alert/40 bg-alert-wash/40")}
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <label className="text-[0.95rem] font-medium text-ink" htmlFor={`f-${f.id}`}>
                              {f.label}
                              {f.label_hi !== f.label && <span className="ml-2 text-[0.85rem] font-normal text-ink-faint">{f.label_hi}</span>}
                              {f.required && v == null && <span className="ml-1 text-alert">•</span>}
                            </label>
                            {asked && <span className="eyebrow-sm text-alert">Suraksha is asking</span>}
                            {prov && <span className="eyebrow-sm text-ink-faint">by {PROV_LABEL[prov]}</span>}
                          </div>
                          {f.hint && <div className="text-[0.78rem] text-ink-faint">{f.hint}</div>}
                          <div className="mt-2">
                            {f.type === "choice" ? (
                              <div className="flex flex-wrap gap-1.5">
                                {f.options!.map((o) => (
                                  <button
                                    key={o.value}
                                    type="button"
                                    className={cn("opt", v === o.value && "is-on", v === o.value && `tone-${tone(f, o.value)}`)}
                                    onClick={() => setField(f.id, v === o.value ? null : o.value)}
                                  >
                                    {o.label} <span className="opacity-70">· {o.label_hi}</span>
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <input
                                id={`f-${f.id}`}
                                className="field"
                                inputMode={f.type === "number" ? "numeric" : "text"}
                                placeholder={f.type === "number" ? `${f.min}–${f.max} ${f.unit ?? ""}` : "Say it or type it"}
                                value={draft[f.id] ?? (v == null ? "" : String(v))}
                                onChange={(e) => setDraft((d) => ({ ...d, [f.id]: e.target.value }))}
                                onBlur={() => {
                                  if (draft[f.id] === undefined) return;
                                  setField(f.id, draft[f.id]!.trim() || null);
                                  setDraft(({ [f.id]: _drop, ...rest }) => rest);
                                }}
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-agent-id="save_checkin"
                className="btn btn-primary btn-lg"
                disabled={!session.complete}
                onClick={() => send({ type: "finish_checkin" })}
              >
                <Check size={18} /> Save check-in
              </button>
              <button type="button" data-agent-id="cancel_checkin" className="btn btn-ghost" onClick={() => send({ type: "cancel_checkin" })}>
                Discard
              </button>
            </div>
          </div>

          <aside className="flex flex-col gap-4">
            <section className="panel flex max-h-[560px] min-h-[240px] flex-col overflow-hidden">
              <header className="panel-head">
                <h2 className="eyebrow m-0 text-ink-soft">Conversation</h2>
                {session.awaiting_confirmation && <span className="chip chip-warn">Waiting for “haan, save”</span>}
              </header>
              <div className="thin-scroll flex flex-1 flex-col gap-2.5 overflow-y-auto p-4">
                {session.transcript.map((t, i) => (
                  <div key={`${t.timestamp}-${i}`} className={cn("bubble", t.speaker === "agent" ? "bubble-ai" : "bubble-user")}>
                    <div className="eyebrow-sm mb-1 text-ink-faint">
                      {t.speaker === "agent" ? "Suraksha" : "She said"} · {formatClock(t.timestamp)}
                      {t.source && t.speaker === "patient" ? ` · ${TURN_SOURCE[t.source] ?? t.source}` : ""}
                    </div>
                    <p className="m-0 text-[0.93rem] leading-relaxed text-ink">{t.text}</p>
                  </div>
                ))}
              </div>
            </section>
            <section className="panel p-5">
              <h2 className="eyebrow m-0 mb-3 flex items-center gap-2 text-ink-faint">
                <Watch size={16} /> From the watch
              </h2>
              <div className="grid grid-cols-3 gap-2 text-center">
                {(
                  [
                    ["Heart rate", session.vitals.heart_rate, "bpm"],
                    ["SpO₂", session.vitals.spo2, "%"],
                    ["Steps", session.vitals.steps, ""],
                  ] as const
                ).map(([label, val, unit]) => (
                  <div key={label} className="panel-sunk px-2 py-3">
                    <div className="eyebrow-sm text-ink-faint">{label}</div>
                    <div className="tnum mt-1 text-[1.1rem] font-semibold text-ink">{val ?? "—"}</div>
                    <div className="text-[0.7rem] text-ink-faint">{val == null ? "not measured" : unit}</div>
                  </div>
                ))}
              </div>
            </section>
          </aside>
        </div>
      )}
    </AppShell>
  );
}

function ResultCard({ risk, reasons, source, onAgain }: { risk: "green" | "amber" | "red"; reasons: string[]; source: string; onAgain: () => void }) {
  const cls = risk === "red" ? ["border-alert/40", "text-alert"] : risk === "amber" ? ["border-warn/50", "text-warn"] : ["border-ok/40", "text-ok"];
  return (
    <section className={cn("panel p-7", cls[0])}>
      <p className={cn("eyebrow m-0", cls[1])}>
        Saved · {source === "voice" ? "filled by voice (Wispr Flow)" : source === "phone" ? "filled on a phone call (Wispr Flow)" : source === "watch" ? "filled on the watch (Wispr Flow)" : source}
      </p>
      <h2 className="display m-0 mt-2 text-[1.8rem] text-ink">{RISK_LABEL[risk]}</h2>
      {reasons.length > 0 ? (
        <ul className="m-0 mt-3 list-disc pl-5 text-ink-soft">
          {reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      ) : (
        <p className="m-0 mt-3 text-ink-soft">All medicines taken, nothing worrying.</p>
      )}
      <p className="m-0 mt-3 text-[0.9rem] text-ink-faint">
        {risk === "green" ? "Nobody is disturbed." : risk === "amber" ? "Her doctor and family get a WhatsApp/SMS summary." : "Her family gets a call and a message now."}
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Link href="/doctor" className="btn btn-primary no-underline">
          Open the dashboard
        </Link>
        <button type="button" className="btn btn-ghost" onClick={onAgain}>
          New check-in
        </button>
      </div>
    </section>
  );
}
