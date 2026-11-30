/** Mirrors backend/src/types.ts (SOS session over /ws). */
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

export type ContactRole = "family" | "neighbour" | "doctor" | "emergency";

export interface EscalationHop {
  contact_id: string;
  contact_name: string;
  contact_role: ContactRole;
  relation: string;
  status: "pending" | "notified" | "acknowledged" | "timed_out" | "skipped" | "failed";
  notified_at?: string;
  phone?: string;
  channel?: "voice" | "sms" | "whatsapp" | "simulated";
  simulated: boolean;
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

export const IDLE_SESSION: SessionEvent = {
  session_id: "",
  state: "idle",
  trigger_type: null,
  severity: null,
  transcript: [],
  handoff: null,
  escalation_chain: [],
  timeline: [],
  started_at: null,
  updated_at: new Date(0).toISOString(),
  no_response_deadline: null,
};

export const STATE_LABEL: Record<SessionState, string> = {
  idle: "No alert",
  listening: "Listening",
  triaging: "Asking her first",
  reassuring: "Reassuring",
  handoff_generated: "Handoff ready",
  escalating: "Calling family",
  awaiting_handover: "Help on the way",
  resolved: "Resolved",
};

export const ROLE_LABEL: Record<ContactRole, string> = {
  family: "Family",
  neighbour: "Neighbour",
  doctor: "Doctor",
  emergency: "Emergency",
};

export const TRIGGER_LABEL: Record<TriggerType, string> = {
  fall_detected: "Fall detected by sensor",
  simulated_fall: "Simulated fall",
  manual_tap: "Help button",
  voice_distress: "Distress words",
};

export function isActive(s: SessionEvent): boolean {
  return s.state !== "idle" && s.state !== "resolved";
}
