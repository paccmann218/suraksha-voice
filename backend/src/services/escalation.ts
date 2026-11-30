import { config } from "../config.js";
import type { Contact } from "../household/types.js";
import { sessionStore, type SessionStore } from "../state/sessionStore.js";
import type { EscalationHop } from "../types.js";
import { normalizeE164, type NotifyResult, twilioNotifier } from "./twilio.js";

export interface EscalationNotifier {
  readonly canCall: boolean;
  readonly canMessage: boolean;
  callAlert(to: string, script: string, lang: string): Promise<NotifyResult>;
  sendMessage(to: string, body: string): Promise<NotifyResult>;
}

export type HopEventKind = "notified" | "acknowledged" | "timed_out" | "skipped" | "failed" | "exhausted";

export interface HopEvent {
  kind: HopEventKind;
  index: number;
  hop: EscalationHop | null;
  /** Who/what produced the event: "keypad", "sms", "web", "timeout", "no-answer"… */
  via?: string;
}

export interface HopScript {
  /** Spoken on the alert call. */
  call: string;
  /** WhatsApp/SMS body (includes the family link). */
  message: string;
  lang: string;
}

type WaitOutcome = "ack" | "timeout" | "no_answer" | "declined" | "stopped";

/**
 * Order: family by their order, then the neighbour, then emergency contacts.
 * The doctor is not part of the emergency chain.
 */
export function buildChain(contacts: Contact[]): EscalationHop[] {
  const rank = { family: 0, neighbour: 1, emergency: 2, doctor: 9 } as const;
  return contacts
    .filter((c) => c.role !== "doctor")
    .sort((a, b) => rank[a.role] - rank[b.role] || a.order - b.order)
    .map((c) => ({
      contact_id: c.id,
      contact_name: c.name,
      contact_role: c.role,
      relation: c.relation,
      phone: c.phone || undefined,
      status: "pending" as const,
      simulated: false,
    }));
}

/**
 * Walks the chain one person at a time:
 *   notify (real call + message, or a labelled simulation without Twilio)
 *   → wait for "on my way" (press 1, SMS YES, or the family web page)
 *   → no answer / declined / timeout → next person.
 * Any acknowledgement stops the chain. Hops never acknowledge themselves.
 */
export class EscalationService {
  private runId = 0;
  private running = false;
  private timers: NodeJS.Timeout[] = [];
  private waiter: { index: number; resolve: (o: WaitOutcome) => void } | null = null;
  private onEvent: (e: HopEvent) => void = () => {};

  constructor(
    private readonly notifier: EscalationNotifier = twilioNotifier,
    private readonly store: SessionStore = sessionStore
  ) {}

  isRunning(): boolean {
    return this.running;
  }

  get live(): boolean {
    return this.notifier.canCall || this.notifier.canMessage;
  }

  start(chain: EscalationHop[], opts: { onEvent: (e: HopEvent) => void; scriptFor: (hop: EscalationHop) => HopScript }): void {
    this.stop();
    this.running = true;
    const runId = ++this.runId;
    this.onEvent = opts.onEvent;
    this.store.setEscalationChain(chain.map((h) => ({ ...h, status: "pending", simulated: !this.live })));
    void this.run(runId, opts.scriptFor).catch((err) => console.error("[escalation] run crashed:", err));
  }

  stop(): void {
    this.running = false;
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    const w = this.waiter;
    this.waiter = null;
    w?.resolve("stopped");
  }

  /** Mark hop `index` as on the way. Works before or after it was notified. */
  acknowledge(index: number, via: string): boolean {
    const hop = this.store.get().escalation_chain[index];
    if (!hop) return false;
    if (hop.status !== "acknowledged") {
      this.store.updateHop(index, { status: "acknowledged", note: `confirmed via ${via}` }, `${hop.contact_name} is on the way (${via})`);
      this.onEvent({ kind: "acknowledged", index, hop: this.store.get().escalation_chain[index] ?? null, via });
    }
    if (this.waiter?.index === index) {
      const w = this.waiter;
      this.waiter = null;
      w.resolve("ack");
    }
    this.stop();
    return true;
  }

  indexForContact(contactId?: string): number {
    const chain = this.store.get().escalation_chain;
    if (contactId) return chain.findIndex((h) => h.contact_id === contactId);
    // No id (e.g. a shared family link): the person currently being asked, else the first family member
    const current = chain.findIndex((h) => h.status === "notified");
    return current >= 0 ? current : chain.findIndex((h) => h.contact_role === "family");
  }

  indexForPhone(phoneRaw: string): number {
    const target = normalizeE164(phoneRaw);
    if (!target) return -1;
    const chain = this.store.get().escalation_chain;
    const matches = chain.map((h, i) => ({ h, i })).filter(({ h }) => h.phone && normalizeE164(h.phone) === target);
    const prefer = matches.find(({ h }) => h.status === "notified") ?? matches.find(({ h }) => h.status !== "acknowledged") ?? matches[0];
    return prefer?.i ?? -1;
  }

  /** Record what a contact said on the call (transcribed by Wispr Flow). */
  annotate(index: number, note: string, timelineLabel: string): void {
    if (this.store.get().escalation_chain[index]) this.store.updateHop(index, { note }, timelineLabel);
  }

  /** Press 2 / "NO": this person can't come — move on now. */
  decline(index: number, via: string): void {
    const hop = this.store.get().escalation_chain[index];
    if (!hop) return;
    if (this.waiter?.index === index) {
      const w = this.waiter;
      this.waiter = null;
      w.resolve("declined");
    } else if (hop.status === "notified") {
      this.store.updateHop(index, { status: "timed_out", note: `can't come (${via})` });
    }
  }

  /** Twilio call status callback: an unanswered call advances immediately. */
  onCallStatus(callSid: string, status: string): void {
    const chain = this.store.get().escalation_chain;
    const index = chain.findIndex((h) => h.call_sid === callSid);
    if (index < 0) return;
    if (["no-answer", "busy", "failed", "canceled"].includes(status) && this.waiter?.index === index) {
      const w = this.waiter;
      this.waiter = null;
      w.resolve("no_answer");
    }
  }

  private current(runId: number): boolean {
    return this.running && this.runId === runId;
  }

  private async run(runId: number, scriptFor: (hop: EscalationHop) => HopScript): Promise<void> {
    const total = this.store.get().escalation_chain.length;
    for (let i = 0; i < total; i++) {
      if (!this.current(runId)) return;
      const chainNow = this.store.get().escalation_chain;
      if (chainNow.some((h) => h.status === "acknowledged")) {
        this.stop();
        return;
      }
      const hop = chainNow[i]!;

      if (!this.live) {
        this.store.updateHop(i, { status: "notified", channel: "simulated", simulated: true }, `${hop.contact_name}: asked (simulated — Twilio not set)`);
        this.onEvent({ kind: "notified", index: i, hop: this.store.get().escalation_chain[i] ?? null, via: "simulated" });
      } else if (!hop.phone) {
        this.store.updateHop(i, { status: "skipped", note: "no phone number saved" });
        this.onEvent({ kind: "skipped", index: i, hop: this.store.get().escalation_chain[i] ?? null });
        continue;
      } else {
        const s = scriptFor(hop);
        const call = this.notifier.canCall ? await this.notifier.callAlert(hop.phone, s.call, s.lang) : null;
        if (!this.current(runId)) return;
        const msg = this.notifier.canMessage ? await this.notifier.sendMessage(hop.phone, s.message) : null;
        if (!this.current(runId)) return;
        if (!call?.ok && !msg?.ok) {
          this.store.updateHop(i, { status: "failed", note: call?.error ?? msg?.error ?? "send failed" });
          this.onEvent({ kind: "failed", index: i, hop: this.store.get().escalation_chain[i] ?? null });
          continue;
        }
        this.store.updateHop(i, {
          status: "notified",
          channel: call?.ok ? "voice" : msg!.channel,
          call_sid: call?.ok ? call.sid : undefined,
          simulated: false,
        });
        this.onEvent({ kind: "notified", index: i, hop: this.store.get().escalation_chain[i] ?? null, via: call?.ok ? "call" : msg!.channel });
      }

      if (hop.contact_role === "emergency") continue;

      const outcome = await this.waitFor(i, this.live ? config.escalationAckTimeoutMs : config.simulatedAckTimeoutMs, runId);
      if (outcome === "stopped" || outcome === "ack") return;
      const note = outcome === "no_answer" ? "didn't answer" : outcome === "declined" ? "can't come" : "no reply in time";
      if (this.store.get().escalation_chain[i]?.status !== "acknowledged") {
        this.store.updateHop(i, { status: "timed_out", note }, `${hop.contact_name}: ${note}`);
        this.onEvent({ kind: "timed_out", index: i, hop: this.store.get().escalation_chain[i] ?? null, via: outcome });
      }
    }
    if (this.current(runId)) {
      this.running = false;
      this.onEvent({ kind: "exhausted", index: -1, hop: null });
    }
  }

  private waitFor(index: number, timeoutMs: number, runId: number): Promise<WaitOutcome> {
    return new Promise((resolve) => {
      if (!this.current(runId)) return resolve("stopped");
      this.waiter = { index, resolve };
      this.timers.push(
        setTimeout(() => {
          if (this.waiter?.index === index) {
            this.waiter = null;
            resolve("timeout");
          }
        }, timeoutMs)
      );
    });
  }
}

export const escalationService = new EscalationService();
