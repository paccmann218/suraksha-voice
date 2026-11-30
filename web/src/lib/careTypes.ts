/** Mirrors backend care + household types (/care socket, /api/care, /api/household). */

export type FieldValue = string | number | null;
export type ContactRole = "family" | "neighbour" | "doctor" | "emergency";

export interface Medication {
  id: string;
  name: string;
  time: string;
  purpose?: string;
}

export interface Profile {
  id: string;
  name: string;
  full_name: string;
  age: number;
  gender?: "female" | "male" | "other";
  address: string;
  language: string;
  timezone: string;
  conditions: string[];
  medications: Medication[];
  doctor?: string;
  notes?: string;
  phone?: string;
}

export interface Contact {
  id: string;
  name: string;
  relation: string;
  role: ContactRole;
  order: number;
  city?: string;
  phone: string;
}

export interface FieldOption {
  value: string;
  label: string;
  label_hi: string;
}

export interface FormField {
  id: string;
  label: string;
  label_hi: string;
  type: "choice" | "number" | "text";
  group: "medicines" | "symptoms" | "readings" | "day" | "notes";
  required: boolean;
  options?: FieldOption[];
  min?: number;
  max?: number;
  unit?: string;
  med_id?: string;
  hint?: string;
}

export interface CareTurn {
  speaker: "agent" | "patient";
  text: string;
  language: string;
  timestamp: string;
  source?: "voice" | "typed" | "watch" | "dictation" | "phone";
  /** Which device holds the conversation; only that one speaks the line. */
  channel?: "web" | "watch" | "phone";
}

export type Provenance = "voice" | "tap" | "watch" | "dictation" | "phone";
export type RiskLevel = "green" | "amber" | "red";

export interface Vitals {
  heart_rate: number | null;
  spo2: number | null;
  steps: number | null;
}

export interface CheckInRecord {
  id: string;
  date: string;
  completed_at: string;
  values: Record<string, FieldValue>;
  labels: Record<string, string>;
  vitals: Vitals;
  risk: RiskLevel;
  action: "continue_monitoring" | "recommend_doctor_review" | "escalate";
  reasons: string[];
  summary: string;
  transcript: CareTurn[];
  simulated: boolean;
  source: "voice" | "tap" | "mixed" | "watch" | "phone" | "seed";
}

export interface CheckinSession {
  session_id: string;
  status: "idle" | "active" | "submitted";
  started_at: string | null;
  language: string;
  fields: FormField[];
  values: Record<string, FieldValue>;
  provenance: Record<string, Provenance | null>;
  last_changed: string[];
  transcript: CareTurn[];
  vitals: Vitals;
  complete: boolean;
  awaiting_confirmation: boolean;
  /** The field Suraksha just asked about. */
  asking: string | null;
  result: CheckInRecord | null;
}

export interface Alert {
  id: string;
  at: string;
  kind: "checkin" | "sos" | "call" | "message";
  title: string;
  detail: string;
  to?: string;
  channel?: string;
  ok: boolean;
  simulated: boolean;
}

export interface DayPoint {
  date: string;
  risk: RiskLevel;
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
  visit_summary: { lines: string[]; her_words: string[]; period_days: number };
}

export type CareClientMessage =
  | { type: "hello"; role: "patient" | "doctor" | "watch" }
  | { type: "start_checkin" }
  | { type: "patient_text"; text: string; language?: string; source?: Provenance }
  | { type: "set_field"; id: string; value: FieldValue }
  | { type: "finish_checkin" }
  | { type: "cancel_checkin" };

export type CareServerMessage =
  | { type: "care_session"; session: CheckinSession }
  | { type: "care_turn"; turn: CareTurn }
  | { type: "care_doctor"; view: DoctorView }
  | { type: "care_error"; message: string; code?: string };

export const RISK_LABEL: Record<RiskLevel, string> = { green: "All good", amber: "Needs review", red: "Urgent" };
