import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EscalationService, type EscalationNotifier, type HopEvent } from "../src/services/escalation.js";
import { SessionStore } from "../src/state/sessionStore.js";
import type { EscalationHop } from "../src/types.js";

const hop = (id: string, role: EscalationHop["contact_role"], phone?: string): EscalationHop => ({
  contact_id: id,
  contact_name: id,
  contact_role: role,
  relation: role,
  phone,
  status: "pending",
  simulated: false,
});

function notifier(opts: Partial<EscalationNotifier> & { live: boolean }): EscalationNotifier {
  return {
    canCall: opts.live,
    canMessage: opts.live,
    callAlert: opts.callAlert ?? (async () => ({ ok: true, channel: "voice", sid: "CA-default" })),
    sendMessage: opts.sendMessage ?? (async () => ({ ok: true, channel: "sms", sid: "SM1" })),
  };
}

const script = () => ({ call: "x", message: "y", lang: "en-IN" });
const flush = () => vi.advanceTimersByTimeAsync(0);

describe("escalation chain", () => {
  let store: SessionStore;
  beforeEach(() => {
    vi.useFakeTimers();
    store = new SessionStore();
  });
  afterEach(() => vi.useRealTimers());

  it("simulated: asks one person at a time and never acknowledges by itself", async () => {
    const svc = new EscalationService(notifier({ live: false }), store);
    const events: HopEvent[] = [];
    svc.start([hop("rahul", "family"), hop("priya", "family"), hop("sunita", "neighbour")], { onEvent: (e) => events.push(e), scriptFor: script });
    await flush();
    expect(store.get().escalation_chain.map((h) => h.status)).toEqual(["notified", "pending", "pending"]);
    expect(store.get().escalation_chain[0]!.simulated).toBe(true);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(store.get().escalation_chain.map((h) => h.status)).toEqual(["timed_out", "notified", "pending"]);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(store.get().escalation_chain.every((h) => h.status === "timed_out")).toBe(true);
    expect(events.at(-1)!.kind).toBe("exhausted");
    expect(events.some((e) => e.kind === "acknowledged")).toBe(false);
  });

  it("an acknowledgement stops the chain", async () => {
    const svc = new EscalationService(notifier({ live: false }), store);
    svc.start([hop("rahul", "family"), hop("priya", "family")], { onEvent: () => {}, scriptFor: script });
    await flush();
    svc.acknowledge(0, "web");
    await vi.advanceTimersByTimeAsync(120_000);
    expect(store.get().escalation_chain.map((h) => h.status)).toEqual(["acknowledged", "pending"]);
    expect(svc.isRunning()).toBe(false);
  });

  it("live: skips people without a number and advances on an unanswered call", async () => {
    const svc = new EscalationService(notifier({ live: true, callAlert: async () => ({ ok: true, channel: "voice", sid: "CA-rahul" }) }), store);
    svc.start([hop("nobody", "family"), hop("rahul", "family", "+919800000001"), hop("priya", "family", "+919800000002")], { onEvent: () => {}, scriptFor: script });
    await flush();
    expect(store.get().escalation_chain[0]!.status).toBe("skipped");
    expect(store.get().escalation_chain[1]!.status).toBe("notified");
    svc.onCallStatus("CA-rahul", "no-answer");
    await flush();
    expect(store.get().escalation_chain[1]!.status).toBe("timed_out");
    expect(store.get().escalation_chain[2]!.status).toBe("notified");
  });

  it("live: a failed call and message moves on to the next person", async () => {
    const svc = new EscalationService(
      notifier({
        live: true,
        callAlert: async () => ({ ok: false, channel: "voice", error: "bad number" }),
        sendMessage: async () => ({ ok: false, channel: "sms", error: "bad" }),
      }),
      store
    );
    svc.start([hop("rahul", "family", "+1"), hop("priya", "family", "+2")], { onEvent: () => {}, scriptFor: script });
    await flush();
    await flush();
    expect(store.get().escalation_chain.map((h) => h.status)).toEqual(["failed", "failed"]);
  });

  it("acknowledging a later contact (who saw the link first) stops the chain too", async () => {
    const svc = new EscalationService(notifier({ live: false }), store);
    svc.start([hop("rahul", "family"), hop("priya", "family")], { onEvent: () => {}, scriptFor: script });
    await flush();
    svc.acknowledge(svc.indexForContact("priya"), "web");
    expect(store.get().escalation_chain[1]!.status).toBe("acknowledged");
    expect(svc.isRunning()).toBe(false);
  });
});
