import { householdStore } from "../household/store.js";
import type { Alert, CheckInRecord, Contact, Profile } from "../household/types.js";

export interface DayPoint {
  date: string;
  risk: CheckInRecord["risk"];
  simulated: boolean;
  doses_taken: number;
  doses_missed: number;
  dizziness: string | null;
  sugar: number | null;
  bp_systolic: number | null;
  sleep: string | null;
}

export interface DoctorView {
  profile: Profile;
  contacts: Contact[];
  latest: CheckInRecord | null;
  days: DayPoint[];
  adherence_pct: number | null;
  missed_doses_14d: number;
  dizzy_days_14d: number;
  avg_sugar_14d: number | null;
  signals: string[];
  alerts: Alert[];
  live_checkins: number;
  /** The pre-visit report for her doctor: counts from the records, plus her own words. */
  visit_summary: { lines: string[]; her_words: string[]; period_days: number };
}

const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

export function buildDoctorView(): DoctorView {
  const h = householdStore.get();
  const all = [...h.checkins].sort((a, b) => a.completed_at.localeCompare(b.completed_at));
  // One point per date: the latest check-in of that day
  const byDate = new Map<string, CheckInRecord>();
  for (const c of all) byDate.set(c.date, c);
  const recent = [...byDate.values()].slice(-14);

  const days: DayPoint[] = recent.map((c) => {
    const doses = Object.entries(c.values).filter(([k]) => k.startsWith("dose_"));
    return {
      date: c.date,
      risk: c.risk,
      simulated: c.simulated,
      doses_taken: doses.filter(([, v]) => v === "taken").length,
      doses_missed: doses.filter(([, v]) => v === "missed").length,
      dizziness: str(c.values.dizziness),
      sugar: num(c.values.sugar_mgdl),
      bp_systolic: num(c.values.bp_systolic),
      sleep: str(c.values.sleep),
    };
  });

  const taken = days.reduce((n, d) => n + d.doses_taken, 0);
  const missed = days.reduce((n, d) => n + d.doses_missed, 0);
  const sugars = days.map((d) => d.sugar).filter((s): s is number => s !== null);
  const dizzy = days.filter((d) => d.dizziness === "mild" || d.dizziness === "severe").length;

  const signals: string[] = [];
  if (missed > 0) signals.push(`${missed} missed dose${missed === 1 ? "" : "s"} in ${days.length} days`);
  const evening = new Set(h.profile.medications.filter((m) => Number(m.time.slice(0, 2)) >= 17).map((m) => `dose_${m.id}`));
  const eveningMissed = recent.filter((c) =>
    Object.entries(c.values).some(([k, v]) => evening.has(k) && v === "missed")
  ).length;
  if (eveningMissed >= 2) signals.push(`Evening doses are the ones she misses (${eveningMissed} days)`);
  if (dizzy >= 3) signals.push(`Dizziness on ${dizzy} of ${days.length} days — check for low BP on standing`);
  if (sugars.length >= 3) {
    const avg = Math.round(sugars.reduce((a, b) => a + b, 0) / sugars.length);
    signals.push(`Average sugar ${avg} mg/dL over ${sugars.length} readings`);
  }
  const poorSleep = days.filter((d) => d.sleep === "poor").length;
  if (poorSleep >= 2) signals.push(`Poor sleep on ${poorSleep} nights`);

  // Pre-visit report (Round 1: "BP tablets: 56 of 60 taken. Dizzy on standing: 9 mornings.")
  const lines: string[] = [];
  const byMed = new Map<string, { name: string; taken: number; total: number }>();
  for (const c of recent) {
    for (const m of h.profile.medications) {
      const v = c.values[`dose_${m.id}`];
      if (v !== "taken" && v !== "missed") continue;
      const key = m.name;
      const row = byMed.get(key) ?? { name: m.name, taken: 0, total: 0 };
      row.total += 1;
      if (v === "taken") row.taken += 1;
      byMed.set(key, row);
    }
  }
  for (const r of byMed.values()) lines.push(`${r.name}: ${r.taken} of ${r.total} doses taken`);
  if (days.length) lines.push(`Dizzy on ${dizzy} of ${days.length} days`);
  if (sugars.length) lines.push(`Sugar (her readings): avg ${Math.round(sugars.reduce((a, b) => a + b, 0) / sugars.length)}, range ${Math.min(...sugars)}–${Math.max(...sugars)} mg/dL`);
  if (poorSleep) lines.push(`Poor sleep on ${poorSleep} nights`);
  const redAmber = recent.filter((c) => c.risk !== "green").length;
  if (redAmber) lines.push(`${redAmber} check-in${redAmber === 1 ? "" : "s"} flagged for review`);
  // Only live check-ins: seeded history is simulated and must not be presented as her words
  const herWords = recent
    .filter((c) => !c.simulated)
    .map((c) => (typeof c.values.notes === "string" ? c.values.notes.trim() : ""))
    .filter(Boolean)
    .slice(-4)
    .reverse();

  return {
    visit_summary: { lines, her_words: herWords, period_days: days.length },
    profile: h.profile,
    contacts: householdStore.contacts(),
    latest: all.at(-1) ?? null,
    days,
    adherence_pct: taken + missed > 0 ? Math.round((taken / (taken + missed)) * 100) : null,
    missed_doses_14d: missed,
    dizzy_days_14d: dizzy,
    avg_sugar_14d: sugars.length ? Math.round(sugars.reduce((a, b) => a + b, 0) / sugars.length) : null,
    signals,
    alerts: [...h.alerts].reverse().slice(0, 20),
    live_checkins: all.filter((c) => !c.simulated).length,
  };
}
