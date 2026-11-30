import { randomUUID } from "node:crypto";
import { householdStore } from "../household/store.js";
import type {
  ConversationTurn,
  EscalationHop,
  HandoffSummary,
  SessionEvent,
  SessionState,
  Severity,
  TimelineEntry,
  TriggerType,
} from "../types.js";
import { assertTransition } from "./machine.js";

type Listener = (session: SessionEvent, reason: string) => void;

const nowIso = () => new Date().toISOString();

function emptySession(): SessionEvent {
  return {
    session_id: randomUUID(),
    state: "idle",
    trigger_type: null,
    severity: null,
    transcript: [],
    handoff: null,
    escalation_chain: [],
    timeline: [],
    started_at: null,
    updated_at: nowIso(),
    no_response_deadline: null,
  };
}

/** The live SOS session (one per household). */
export class SessionStore {
  private session: SessionEvent = emptySession();
  private listeners = new Set<Listener>();

  get(): SessionEvent {
    return structuredClone(this.session);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(reason: string): void {
    this.session.updated_at = nowIso();
    const snap = this.get();
    for (const l of this.listeners) l(snap, reason);
  }

  addTimeline(label: string): void {
    const started = this.session.started_at ? new Date(this.session.started_at).getTime() : Date.now();
    const entry: TimelineEntry = { label, at: nowIso(), elapsed_ms: Date.now() - started };
    this.session.timeline.push(entry);
  }

  reset(): SessionEvent {
    this.session = emptySession();
    this.emit("reset");
    return this.get();
  }

  isActive(): boolean {
    return this.session.state !== "idle" && this.session.state !== "resolved";
  }

  transition(to: SessionState, label?: string): SessionEvent {
    if (this.session.state === to) return this.get();
    assertTransition(this.session.state, to);
    this.session.state = to;
    if (label) this.addTimeline(label);
    this.emit(`state:${to}`);
    return this.get();
  }

  /** Move toward `to` through legal intermediate states (no-op if already past). */
  advanceTo(to: "handoff_generated" | "escalating" | "awaiting_handover"): void {
    const order: SessionState[] = ["listening", "triaging", "reassuring", "handoff_generated", "escalating", "awaiting_handover"];
    const path: SessionState[] = ["handoff_generated", "escalating", "awaiting_handover"];
    const targetIdx = path.indexOf(to);
    for (const step of path.slice(0, targetIdx + 1)) {
      if (order.indexOf(this.session.state) < order.indexOf(step)) {
        try {
          this.transition(step, step.replace(/_/g, " "));
        } catch {
          /* already past */
        }
      }
    }
  }

  startFromTrigger(trigger: TriggerType): SessionEvent {
    this.session = emptySession();
    this.session.trigger_type = trigger;
    this.session.started_at = nowIso();
    this.session.state = "listening";
    this.addTimeline(`trigger: ${trigger.replace(/_/g, " ")}`);
    this.emit("trigger");
    return this.get();
  }

  setNoResponseDeadline(iso: string | null): void {
    this.session.no_response_deadline = iso;
    this.emit("deadline");
  }

  setSeverity(severity: Severity, reasoning?: string): SessionEvent {
    this.session.severity = severity;
    this.addTimeline(`assessed ${severity}${reasoning ? ` — ${reasoning.slice(0, 70)}` : ""}`);
    this.emit("severity");
    return this.get();
  }

  appendTurn(turn: ConversationTurn): SessionEvent {
    this.session.transcript.push(turn);
    this.emit("transcript");
    return this.get();
  }

  setHandoff(handoff: HandoffSummary): SessionEvent {
    this.session.handoff = handoff;
    this.addTimeline("handoff note ready");
    this.emit("handoff");
    return this.get();
  }

  setEscalationChain(chain: EscalationHop[]): SessionEvent {
    this.session.escalation_chain = chain;
    this.emit("escalation_chain");
    return this.get();
  }

  updateHop(index: number, patch: Partial<EscalationHop>, timelineLabel?: string): SessionEvent {
    const hop = this.session.escalation_chain[index];
    if (!hop) return this.get();
    Object.assign(hop, patch);
    if (patch.status === "notified" && !hop.notified_at) hop.notified_at = nowIso();
    this.addTimeline(timelineLabel ?? `${hop.contact_name}: ${hop.status.replace(/_/g, " ")}`);
    this.emit("escalation_hop");
    return this.get();
  }

  /** Handoff built from the household profile — never invented demo data. */
  buildHandoff(partial: {
    condition: string;
    symptoms: string[];
    recommended_action: string;
    severity: Severity;
  }): HandoffSummary {
    const p = householdStore.profile();
    return {
      patient_name: p.full_name,
      age: p.age,
      location: p.address,
      condition: partial.condition.trim() || "Possible emergency — details pending",
      symptoms: partial.symptoms.filter(Boolean).length ? partial.symptoms.filter(Boolean) : ["not reported yet"],
      medical_history: [...p.conditions],
      medications: p.medications.map((m) => `${m.name} at ${m.time}`),
      recommended_action: partial.recommended_action.trim() || "Go to her now and check on her",
      severity: partial.severity,
      generated_at: nowIso(),
    };
  }
}

export const sessionStore = new SessionStore();
