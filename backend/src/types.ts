import type { ContactRole } from "./household/types.js";

/**
 * fall_detected  — the watch or phone accelerometer saw a fall
 * simulated_fall — the "Simulate fall" button (same path, labelled)
 * manual_tap     — the Help button (escalates at once)
 * voice_distress — she said something alarming to the agent
 */
export type TriggerType = "fall_detected" | "simulated_fall" | "manual_tap" | "voice_distress";

export type SessionState =
  | "idle"
  | "listening"
  | "triaging"
  | "reassuring"
  | "handoff_generated"
  | "escalating"
  | "awaiting_handover"
  | "resolved";

export type Severity = "low" | "medium" | "high";

export interface ConversationTurn {
  speaker: "patient" | "ai";
  text: string;
  timestamp: string;
  language: string;
}

export interface HandoffSummary {
  patient_name: string;
  age: number;
  location: string;
  condition: string;
  symptoms: string[];
  medical_history: string[];
  medications: string[];
  recommended_action: string;
  severity: Severity;
  generated_at: string;
}

export type HopStatus =
  | "pending"
  | "notified"
  | "acknowledged"
  | "timed_out"
  | "skipped"
  | "failed";

export interface EscalationHop {
  contact_id: string;
  contact_name: string;
  contact_role: ContactRole;
  relation: string;
  status: HopStatus;
  notified_at?: string;
  phone?: string;
  channel?: "voice" | "sms" | "whatsapp" | "simulated";
  /** True when no real call/message was placed (no Twilio or no number). */
  simulated: boolean;
  call_sid?: string;
  note?: string;
}

export interface TimelineEntry {
  label: string;
  at: string;
  elapsed_ms: number;
}

export interface SessionEvent {
  session_id: string;
  state: SessionState;
  trigger_type: TriggerType | null;
  severity: Severity | null;
  transcript: ConversationTurn[];
  handoff: HandoffSummary | null;
  escalation_chain: EscalationHop[];
  timeline: TimelineEntry[];
  started_at: string | null;
  updated_at: string;
  /** ISO time when the no-response timer fires (after a fall), else null. */
  no_response_deadline: string | null;
}

export type ClientRole = "dashboard" | "patient" | "watch" | "family";

export type ClientMessage =
  | { type: "hello"; role: ClientRole }
  | { type: "trigger"; trigger_type: TriggerType }
  | { type: "patient_text"; text: string; language?: string }
  | { type: "patient_audio"; audio_base64: string; mime_type?: string }
  | { type: "confirm_arrival" }
  | { type: "family_on_my_way"; contact_id?: string }
  | { type: "family_arrived" }
  | { type: "reset" };

export type ServerMessage =
  | { type: "session"; session: SessionEvent }
  | { type: "transcript_delta"; turn: ConversationTurn; session_id: string }
  | { type: "error"; message: string; code?: string };
