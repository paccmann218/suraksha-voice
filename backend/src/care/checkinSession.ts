import { randomUUID } from "node:crypto";
import { householdStore, localDateKey } from "../household/store.js";
import type { CareTurn, CheckInRecord, FieldValue, Vitals } from "../household/types.js";
import { buildCheckinForm, coerceFieldValue, missingRequired } from "./form.js";
import { classifyRisk } from "./risk.js";
import type { CheckinSession, Provenance } from "./types.js";

type Listener = (s: CheckinSession) => void;

const EMPTY_VITALS: Vitals = { heart_rate: null, spo2: null, steps: null };

function idle(): CheckinSession {
  return {
    session_id: randomUUID(),
    status: "idle",
    started_at: null,
    language: householdStore.profile().language,
    fields: buildCheckinForm(householdStore.profile()),
    values: {},
    provenance: {},
    last_changed: [],
    transcript: [],
    vitals: { ...EMPTY_VITALS },
    complete: false,
    awaiting_confirmation: false,
    asking: null,
    result: null,
  };
}

/**
 * Today's check-in form, owned by the server. One per household, so a voice
 * answer on the watch fills the form open on the tablet, and taps on the
 * tablet are seen by the agent. Unanswered fields stay null.
 */
export class CheckinSessionStore {
  private s: CheckinSession = idle();
  private listeners = new Set<Listener>();

  get(): CheckinSession {
    return structuredClone(this.s);
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private emit(): void {
    this.s.complete = this.s.status === "active" && missingRequired(this.s.fields, this.s.values).length === 0;
    const snap = this.get();
    for (const l of this.listeners) l(snap);
  }

  isActive(): boolean {
    return this.s.status === "active";
  }

  start(): CheckinSession {
    if (this.s.status === "active") return this.get();
    this.s = idle();
    this.s.status = "active";
    this.s.started_at = new Date().toISOString();
    for (const f of this.s.fields) {
      this.s.values[f.id] = null;
      this.s.provenance[f.id] = null;
    }
    this.emit();
    return this.get();
  }

  cancel(): CheckinSession {
    this.s = idle();
    this.emit();
    return this.get();
  }

  setLanguage(lang: string): void {
    this.s.language = lang;
  }

  /** Apply validated answers. Returns the ids that actually changed. */
  setFields(updates: Array<{ id: string; value: unknown }>, prov: Provenance): string[] {
    if (this.s.status !== "active") this.start();
    const changed: string[] = [];
    for (const u of updates) {
      const field = this.s.fields.find((f) => f.id === u.id);
      if (!field) continue;
      const value = coerceFieldValue(field, u.value);
      if (value === undefined) continue;
      if (this.s.values[field.id] === value) continue;
      this.s.values[field.id] = value;
      this.s.provenance[field.id] = value === null ? null : prov;
      changed.push(field.id);
    }
    this.s.last_changed = changed;
    if (changed.length) this.s.awaiting_confirmation = false;
    this.emit();
    return changed;
  }

  setVitals(v: Partial<Vitals>): void {
    const clean = (n: unknown, lo: number, hi: number) =>
      typeof n === "number" && Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n) : null;
    this.s.vitals = {
      heart_rate: clean(v.heart_rate, 25, 230) ?? this.s.vitals.heart_rate,
      spo2: clean(v.spo2, 60, 100) ?? this.s.vitals.spo2,
      steps: clean(v.steps, 0, 100_000) ?? this.s.vitals.steps,
    };
    this.emit();
  }

  setAsking(id: string | null): void {
    this.s.asking = id;
  }

  setAwaitingConfirmation(v: boolean): void {
    this.s.awaiting_confirmation = v;
    this.emit();
  }

  appendTurn(turn: CareTurn): void {
    this.s.transcript.push(turn);
    this.s.transcript = this.s.transcript.slice(-40);
    this.emit();
  }

  /** Classify, persist, and return the record. Requires every required field. */
  submit(): CheckInRecord {
    if (this.s.status !== "active") throw new Error("No check-in in progress.");
    const missing = missingRequired(this.s.fields, this.s.values);
    if (missing.length) throw new Error(`Still missing: ${missing.map((f) => f.label).join(", ")}`);

    const profile = householdStore.profile();
    const prior = householdStore.checkins();
    const r = classifyRisk(profile, this.s.fields, this.s.values, this.s.vitals, prior);
    const provs = new Set(Object.values(this.s.provenance).filter(Boolean));
    const source: CheckInRecord["source"] =
      provs.size > 1 ? "mixed" : provs.has("tap") ? "tap" : provs.has("watch") ? "watch" : provs.has("phone") ? "phone" : "voice";

    const record: CheckInRecord = {
      id: this.s.session_id,
      date: localDateKey(new Date(), profile.timezone),
      completed_at: new Date().toISOString(),
      values: { ...this.s.values },
      labels: Object.fromEntries(this.s.fields.map((f) => [f.id, f.label])),
      vitals: { ...this.s.vitals },
      risk: r.risk,
      action: r.action,
      reasons: r.reasons,
      summary: r.summary,
      transcript: [...this.s.transcript],
      simulated: false,
      source,
    };
    householdStore.addCheckin(record);
    this.s.status = "submitted";
    this.s.result = record;
    this.s.awaiting_confirmation = false;
    this.emit();
    return record;
  }

  missing(): string[] {
    return missingRequired(this.s.fields, this.s.values).map((f) => f.id);
  }

  values(): Record<string, FieldValue> {
    return { ...this.s.values };
  }
}

export const checkinSession = new CheckinSessionStore();
