export type ContactRole = "family" | "neighbour" | "doctor" | "emergency";

export interface Medication {
  id: string;
  name: string;
  /** "HH:MM", local time */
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
  /** BCP-47, e.g. hi-IN */
  language: string;
  timezone: string;
  conditions: string[];
  medications: Medication[];
  doctor?: string;
  notes?: string;
  /** Her own phone, used to bridge "call Priya" requests. */
  phone?: string;
}

export interface Contact {
  id: string;
  name: string;
  relation: string;
  role: ContactRole;
  /** Escalation order (lower first). */
  order: number;
  city?: string;
  phone: string;
}

export type FieldValue = string | number | null;

export interface CareTurn {
  speaker: "agent" | "patient";
  text: string;
  language: string;
  timestamp: string;
  /** How her words arrived. Every spoken path is transcribed by Wispr Flow. */
  source?: "voice" | "typed" | "watch" | "dictation" | "phone";
  /** Which device is holding the conversation — only that device speaks the line. */
  channel?: Channel;
}

export type Channel = "web" | "watch" | "phone";

export type RiskLevel = "green" | "amber" | "red";
export type CareAction = "continue_monitoring" | "recommend_doctor_review" | "escalate";

export interface Vitals {
  heart_rate: number | null;
  spo2: number | null;
  steps: number | null;
}

export interface CheckInRecord {
  id: string;
  /** YYYY-MM-DD local date */
  date: string;
  completed_at: string;
  /** Field id → answer. Unanswered fields are null, never guessed. */
  values: Record<string, FieldValue>;
  /** Field labels at the time of the check-in, for display. */
  labels: Record<string, string>;
  vitals: Vitals;
  risk: RiskLevel;
  action: CareAction;
  reasons: string[];
  summary: string;
  transcript: CareTurn[];
  /** Seeded history is simulated and labelled as such; today is live. */
  simulated: boolean;
  /** How the answers arrived. */
  source: "voice" | "tap" | "mixed" | "watch" | "phone" | "seed";
}

export interface Alert {
  id: string;
  at: string;
  kind: "checkin" | "sos" | "call" | "message";
  title: string;
  detail: string;
  to?: string;
  channel?: "voice" | "sms" | "whatsapp" | "simulated" | "none";
  ok: boolean;
  simulated: boolean;
}

export interface Household {
  version: 1;
  profile: Profile;
  contacts: Contact[];
  checkins: CheckInRecord[];
  alerts: Alert[];
}
