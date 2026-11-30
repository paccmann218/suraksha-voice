import type { CareTurn, CheckInRecord, FieldValue, Vitals } from "../household/types.js";
import type { DoctorView } from "./doctor.js";
import type { FormField } from "./form.js";

/** voice = Wispr Flow API (mic) · dictation = Wispr Flow app · watch / phone = recorded audio via Wispr Flow · tap = screen */
export type Provenance = "voice" | "tap" | "watch" | "dictation" | "phone";

export type CheckinStatus = "idle" | "active" | "submitted";

export interface CheckinSession {
  session_id: string;
  status: CheckinStatus;
  started_at: string | null;
  language: string;
  fields: FormField[];
  values: Record<string, FieldValue>;
  provenance: Record<string, Provenance | null>;
  /** Field ids changed by the last turn (the UI animates them). */
  last_changed: string[];
  transcript: CareTurn[];
  vitals: Vitals;
  /** All required fields answered — ready for the read-back. */
  complete: boolean;
  /** Agent has read back the summary and is waiting for a yes. */
  awaiting_confirmation: boolean;
  /** The field the agent just asked about (so "haan" / "nahi" can answer it). */
  asking: string | null;
  result: CheckInRecord | null;
}

export type CareClientMessage =
  | { type: "hello"; role: "patient" | "doctor" | "watch" }
  | { type: "start_checkin" }
  | { type: "patient_text"; text: string; language?: string; source?: Provenance }
  | { type: "patient_audio"; audio_base64: string; mime_type?: string }
  | { type: "set_field"; id: string; value: FieldValue }
  | { type: "watch_vitals"; resting_hr?: number | null; spo2?: number | null; steps?: number | null }
  | { type: "finish_checkin" }
  | { type: "cancel_checkin" };

export type CareServerMessage =
  | { type: "care_session"; session: CheckinSession }
  | { type: "care_turn"; turn: CareTurn }
  | { type: "care_doctor"; view: DoctorView }
  | { type: "care_error"; message: string; code?: string };
