import { checkinSession } from "../care/checkinSession.js";
import { householdStore } from "../household/store.js";
import { sessionStore } from "../state/sessionStore.js";
import type { WisprContextInput } from "./wispr.js";

/**
 * Wispr Flow context for server-side audio (watch, phone calls). Wispr gets
 * the same signals as the browser mic: what's on "screen" (the check-in form
 * or the emergency), the household's names and medicines as dictionary words,
 * and the last few turns of the conversation.
 */

export function householdDictionary(): string[] {
  const h = householdStore.get();
  return [
    h.profile.name,
    h.profile.full_name,
    ...h.profile.medications.flatMap((m) => [m.name, m.name.split(" ")[0]!]),
    ...h.contacts.map((c) => c.name),
    h.profile.doctor ?? "",
    "Suraksha",
  ].filter(Boolean);
}

function speaker() {
  const p = householdStore.profile();
  return { userFirstName: p.name, userLastName: p.full_name.split(" ").slice(1).join(" ") || undefined };
}

export function checkinWisprContext(channel: string): WisprContextInput {
  const s = checkinSession.get();
  const form = s.fields
    .map((f) => `${f.label}: ${s.values[f.id] ?? "not answered"}`)
    .join("; ");
  return {
    surfaceText: `Daily health check-in (${channel}). Form so far — ${form}`,
    dictionary: householdDictionary(),
    conversation: s.transcript.slice(-6).map((t) => ({ role: t.speaker === "agent" ? ("assistant" as const) : ("user" as const), content: t.text })),
    ...speaker(),
  };
}

export function sosWisprContext(channel: string): WisprContextInput {
  const s = sessionStore.get();
  return {
    surfaceText: `Emergency check (${channel}): the assistant asked if she is okay after ${s.trigger_type?.replace(/_/g, " ") ?? "an alert"}. ${s.handoff?.condition ?? ""}`,
    dictionary: householdDictionary(),
    conversation: s.transcript.slice(-6).map((t) => ({ role: t.speaker === "ai" ? ("assistant" as const) : ("user" as const), content: t.text })),
    ...speaker(),
  };
}

/** A family member answering the alert call. */
export function familyReplyWisprContext(contactName: string): WisprContextInput {
  const p = householdStore.profile();
  return {
    surfaceText: `Phone call to ${contactName}: asked whether they can go to ${p.full_name} now after an emergency alert. Expected answer: yes / haan, I'm coming — or no / nahi, I can't.`,
    dictionary: householdDictionary(),
    userFirstName: contactName,
  };
}
