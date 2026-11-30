"use client";

import { useMemo, useState } from "react";
import { AppNav } from "@/components/ui/AppNav";
import { Phone } from "@/components/ui/Icon";
import { AppShell, Banner, EmptyState, StatTile } from "@/components/ui/Shell";
import { useAgentSurface, useVoice } from "@/components/voice/VoiceProvider";
import { useCareSocket } from "@/hooks/useCareSocket";
import { type DayPoint, RISK_LABEL, type RiskLevel } from "@/lib/careTypes";
import { api } from "@/lib/runtime";
import { cn } from "@/lib/utils";

const RISK_CLS: Record<RiskLevel, string> = {
  green: "chip-ok",
  amber: "chip-warn",
  red: "chip-alert",
};

function TrendChart({ days }: { days: DayPoint[] }) {
  const W = 640;
  const H = 200;
  const pad = { l: 34, r: 12, t: 14, b: 34 };
  const n = Math.max(days.length, 1);
  const colW = (W - pad.l - pad.r) / n;
  const sugars = days.map((d) => d.sugar).filter((s): s is number => s !== null);
  const sMin = Math.min(100, ...sugars);
  const sMax = Math.max(260, ...sugars);
  const y = (v: number) => pad.t + (1 - (v - sMin) / (sMax - sMin)) * (H - pad.t - pad.b);
  const sugarPts = days
    .map((d, i) => (d.sugar === null ? null : `${pad.l + colW * i + colW / 2},${y(d.sugar)}`))
    .filter(Boolean)
    .join(" ");

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Doses, dizziness and sugar over the last days">
      {[140, 200, 250].map((v) => (
        <g key={v}>
          <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeDasharray="3 4" />
          <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" fontSize="10" fill="var(--ink-faint)">
            {v}
          </text>
        </g>
      ))}
      {days.map((d, i) => {
        const x = pad.l + colW * i;
        const total = d.doses_taken + d.doses_missed || 1;
        const barH = 34;
        return (
          <g key={d.date}>
            <rect x={x + colW * 0.2} y={H - pad.b - barH} width={colW * 0.6} height={(barH * d.doses_taken) / total} fill="var(--ok)" opacity={d.simulated ? 0.45 : 0.9} rx="2" />
            <rect
              x={x + colW * 0.2}
              y={H - pad.b - barH + (barH * d.doses_taken) / total}
              width={colW * 0.6}
              height={(barH * d.doses_missed) / total}
              fill="var(--alert)"
              opacity={d.simulated ? 0.45 : 0.9}
              rx="2"
            />
            {(d.dizziness === "mild" || d.dizziness === "severe") && (
              <circle cx={x + colW / 2} cy={pad.t + 6} r={d.dizziness === "severe" ? 6 : 4} fill="var(--warn)" />
            )}
            <text x={x + colW / 2} y={H - 12} textAnchor="middle" fontSize="9.5" fill={d.simulated ? "var(--ink-faint)" : "var(--ink)"} fontWeight={d.simulated ? 400 : 700}>
              {d.date.slice(8)}
            </text>
          </g>
        );
      })}
      {sugarPts && <polyline points={sugarPts} fill="none" stroke="var(--ink)" strokeWidth="1.8" />}
    </svg>
  );
}

export default function DoctorPage() {
  const { doctor, connected } = useCareSocket("doctor");
  const { speakText } = useVoice();
  const readReport = () => {
    if (!doctor) return;
    const v = doctor.visit_summary;
    speakText(`Report for ${doctor.profile.full_name}, last ${v.period_days} days. ${v.lines.join(". ")}.`, "en-IN");
  };
  const [callNote, setCallNote] = useState<string | null>(null);

  const call = async (contactId: string) => {
    setCallNote(null);
    try {
      const r = await api<{ ok: boolean; simulated: boolean; contact_name: string; detail: string }>("/api/household/calls", {
        body: { contact_id: contactId, mode: "message" },
      });
      setCallNote(r.simulated ? `Call to ${r.contact_name} simulated (${r.detail}).` : r.ok ? `Calling ${r.contact_name}…` : `Call failed: ${r.detail}`);
    } catch (e) {
      setCallNote((e as Error).message);
    }
  };

  const resetDemo = async () => {
    await api("/api/household/reset-demo", { body: {} });
  };

  useAgentSurface(
    useMemo(
      () =>
        doctor
          ? {
              title: `Dashboard for ${doctor.profile.full_name}`,
              summary: [
                `Latest check-in: ${doctor.latest ? `${doctor.latest.date}, ${RISK_LABEL[doctor.latest.risk]} — ${doctor.latest.summary}` : "none"}.`,
                `Medicine adherence ${doctor.adherence_pct ?? "—"}% over ${doctor.days.length} days; ${doctor.missed_doses_14d} missed.`,
                `Dizzy on ${doctor.dizzy_days_14d} days. Average sugar ${doctor.avg_sugar_14d ?? "—"}.`,
                doctor.signals.length ? `Signals: ${doctor.signals.join("; ")}.` : "",
                `${doctor.live_checkins} live check-ins; earlier days are simulated demo history.`,
                `Pre-visit report: ${doctor.visit_summary.lines.join("; ")}.`,
              ].join(" "),
              actions: [
                ...doctor.contacts.map((c) => ({ id: `call_${c.id}`, label: `Call ${c.name} (${c.relation})` })),
                { id: "read_report", label: "Read the pre-visit report aloud" },
                { id: "reset_demo", label: "Reset demo data" },
              ],
              onClick: (id: string) => {
                if (id.startsWith("call_")) void call(id.slice(5));
                if (id === "reset_demo") void resetDemo();
                if (id === "read_report") readReport();
              },
            }
          : null,
      [doctor]
    )
  );

  if (!doctor) {
    return (
      <AppShell>
        <AppNav live={connected} />
        <div className="panel p-8 text-center text-ink-faint">Loading the dashboard…</div>
      </AppShell>
    );
  }

  const p = doctor.profile;
  const latest = doctor.latest;
  return (
    <AppShell>
      <AppNav live={connected} />

      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow m-0 text-ink-faint">For her family and Dr. {p.doctor?.replace(/^Dr\.?\s*/i, "").split(",")[0] ?? "—"}</p>
          <h1 className="display m-0 mt-2 text-[clamp(1.7rem,3.6vw,2.4rem)] text-ink">
            {p.full_name}, {p.age}
          </h1>
          <p className="m-0 mt-1 text-ink-soft">
            {p.conditions.join(" · ")} — {p.medications.map((m) => `${m.name} ${m.time}`).join(", ")}
          </p>
        </div>
        {latest && <span className={cn("chip px-3 py-1.5", RISK_CLS[latest.risk])}>Latest: {RISK_LABEL[latest.risk]}</span>}
      </section>

      {callNote && <Banner tone="calm">{callNote}</Banner>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Doses taken" value={doctor.adherence_pct === null ? "—" : `${doctor.adherence_pct}%`} hint={`${doctor.missed_doses_14d} missed in ${doctor.days.length} days`} tone={doctor.missed_doses_14d > 2 ? "warn" : "ok"} />
        <StatTile label="Dizzy days" value={String(doctor.dizzy_days_14d)} hint="mild or severe" tone={doctor.dizzy_days_14d >= 3 ? "warn" : undefined} />
        <StatTile label="Avg sugar" value={doctor.avg_sugar_14d === null ? "—" : String(doctor.avg_sugar_14d)} hint="mg/dL, from her check-ins" />
        <StatTile label="Live check-ins" value={String(doctor.live_checkins)} hint="earlier days are simulated" />
      </div>

      <section className="panel p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="eyebrow m-0 text-ink-faint">Last {doctor.days.length} days</h2>
          <div className="flex flex-wrap gap-3 text-[0.75rem] text-ink-faint">
            <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-ok" />doses taken</span>
            <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-alert" />missed</span>
            <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-warn" />dizzy</span>
            <span>— sugar</span>
            <span>faded = simulated</span>
          </div>
        </div>
        <TrendChart days={doctor.days} />
        {doctor.signals.length > 0 && (
          <ul className="m-0 mt-3 flex list-none flex-wrap gap-2 p-0">
            {doctor.signals.map((s) => (
              <li key={s} className="chip chip-warn">
                {s}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel border-calm/25 p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="eyebrow m-0 text-ink-faint">Before her next visit · last {doctor.visit_summary.period_days} days</h2>
          <div className="flex gap-2">
            <button type="button" data-agent-id="read_report" className="btn btn-ghost" onClick={readReport}>
              Read it aloud
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => window.print()}>
              Print
            </button>
          </div>
        </div>
        <ul className="m-0 grid list-none gap-1.5 p-0 text-[0.98rem] text-ink md:grid-cols-2">
          {doctor.visit_summary.lines.map((l) => (
            <li key={l} className="panel-sunk px-3.5 py-2.5">
              {l}
            </li>
          ))}
        </ul>
        {doctor.visit_summary.her_words.length > 0 && (
          <div className="mt-3 text-[0.9rem] text-ink-soft">
            <span className="eyebrow-sm text-ink-faint">In her words (spoken, transcribed by Wispr Flow): </span>
            {doctor.visit_summary.her_words.map((w) => `“${w}”`).join(" · ")}
          </div>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <section className="panel p-5">
          <h2 className="eyebrow m-0 mb-3 text-ink-faint">Latest check-in</h2>
          {!latest ? (
            <EmptyState icon={<Phone size={24} />}>No check-ins yet.</EmptyState>
          ) : (
            <div className="flex flex-col gap-2 text-[0.92rem]">
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn("chip", RISK_CLS[latest.risk])}>{RISK_LABEL[latest.risk]}</span>
                <span className="text-ink-faint">
                  {latest.date} · {latest.simulated ? "simulated history" : `live, ${latest.source === "voice" ? "by voice" : latest.source}`}
                </span>
              </div>
              {latest.reasons.length > 0 && (
                <ul className="m-0 list-disc pl-5 text-ink">
                  {latest.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              )}
              {latest.values.notes && <p className="m-0 italic text-ink-soft">“{String(latest.values.notes)}”</p>}
              {latest.transcript.length > 0 && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-ink-faint">Conversation ({latest.transcript.length} lines)</summary>
                  <div className="mt-2 flex flex-col gap-1.5">
                    {latest.transcript.map((t, i) => (
                      <p key={i} className="m-0">
                        <span className="eyebrow-sm text-ink-faint">{t.speaker === "agent" ? "Suraksha" : "Her"}: </span>
                        {t.text}
                      </p>
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}
        </section>

        <section className="panel p-5">
          <h2 className="eyebrow m-0 mb-3 text-ink-faint">Family & doctor</h2>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {doctor.contacts.map((c) => (
              <li key={c.id} className="panel-sunk flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div>
                  <div className="font-medium text-ink">{c.name}</div>
                  <div className="text-[0.78rem] text-ink-faint">
                    {c.relation}
                    {c.city ? ` · ${c.city}` : ""} · {c.phone ? c.phone : "no phone saved"}
                  </div>
                </div>
                <button type="button" data-agent-id={`call_${c.id}`} className="btn btn-ghost" onClick={() => void call(c.id)}>
                  <Phone size={16} /> Call
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="panel p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="eyebrow m-0 text-ink-faint">Messages & calls Suraksha sent</h2>
          <button type="button" data-agent-id="reset_demo" className="text-[0.8rem] text-ink-faint underline" onClick={() => void resetDemo()}>
            Reset demo data
          </button>
        </div>
        {doctor.alerts.length === 0 ? (
          <p className="m-0 text-[0.9rem] text-ink-faint">Nothing sent yet. Amber or red check-ins and calls show up here.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {doctor.alerts.map((a) => (
              <li key={a.id} className="panel-sunk px-3.5 py-2.5 text-[0.88rem]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-ink">{a.title}</span>
                  <span className="flex gap-1.5">
                    {a.simulated && <span className="chip chip-warn">simulated</span>}
                    {!a.ok && <span className="chip chip-alert">failed</span>}
                    <span className="text-[0.75rem] text-ink-faint">{new Date(a.at).toLocaleString()}</span>
                  </span>
                </div>
                <details>
                  <summary className="cursor-pointer text-[0.8rem] text-ink-faint">What was sent</summary>
                  <pre className="m-0 mt-1 whitespace-pre-wrap font-sans text-[0.82rem] text-ink-soft">{a.detail}</pre>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </AppShell>
  );
}
