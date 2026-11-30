import { config } from "../config.js";
import { householdStore } from "../household/store.js";
import { getLlm } from "../llm/index.js";
import { wisprConfigured } from "../voice/wispr.js";
import { pick } from "./language.js";
import { twilioNotifier } from "./twilio.js";

/** What's still missing before the phone check-in (Twilio → Wispr Flow) can run. */
export function phoneCheckinMissing(): string[] {
  const p = householdStore.profile();
  return [
    !wisprConfigured() && "WISPR_API_KEY",
    !getLlm() && "GEMINI_API_KEY or ANTHROPIC_API_KEY",
    !twilioNotifier.canCall && "TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_VOICE_FROM",
    !config.publicUrl && "PUBLIC_URL (or NGROK_AUTHTOKEN)",
    !p.phone && "her phone number (profile or CONTACT_PATIENT_PHONE)",
  ].filter((x): x is string => Boolean(x));
}

export interface CallOutcome {
  ok: boolean;
  simulated: boolean;
  contact_id: string;
  contact_name: string;
  detail: string;
}

/**
 * "Priya ko phone lagao" / the Call buttons.
 *   bridge  — ring her phone, then connect her to the contact (needs her phone number)
 *   message — ring the contact and play a short message ("Amma asked you to call her")
 * Without Twilio or a number the call is recorded as simulated, never faked as real.
 */
export async function callContact(contactId: string, mode: "bridge" | "message" = "bridge", message?: string): Promise<CallOutcome> {
  const contact = householdStore.contact(contactId);
  if (!contact) throw new Error(`Unknown contact: ${contactId}`);
  const p = householdStore.profile();
  const lang = p.language;
  const base = { contact_id: contact.id, contact_name: contact.name };

  const script =
    message?.trim() ||
    pick(lang, {
      hi: `${contact.name} जी, ${p.name} ने सुरक्षा से कहा है कि आप उन्हें फ़ोन करें।`,
      en: `${contact.name}, ${p.name} asked Suraksha to have you call her back.`,
    });

  if (!twilioNotifier.canCall || !contact.phone) {
    const why = !twilioNotifier.canCall ? "Twilio not set" : `no phone number for ${contact.name}`;
    householdStore.addAlert({ kind: "call", title: `Call to ${contact.name} (simulated — ${why})`, detail: script, to: contact.name, channel: "simulated", ok: true, simulated: true });
    return { ...base, ok: true, simulated: true, detail: why };
  }

  const res =
    mode === "bridge" && p.phone
      ? await twilioNotifier.bridgeCall(p.phone, contact.phone, contact.name, lang)
      : await twilioNotifier.callScript(contact.phone, script, lang);
  const how = mode === "bridge" && p.phone ? "connecting her phone" : "message call";
  householdStore.addAlert({
    kind: "call",
    title: `Call to ${contact.name} ${res.ok ? "placed" : "failed"} (${how})`,
    detail: res.ok ? script : res.error ?? "failed",
    to: contact.name,
    channel: "voice",
    ok: res.ok,
    simulated: false,
  });
  return { ...base, ok: res.ok, simulated: false, detail: res.ok ? how : res.error ?? "failed" };
}

export async function messageContact(contactId: string, text: string): Promise<CallOutcome> {
  const contact = householdStore.contact(contactId);
  if (!contact) throw new Error(`Unknown contact: ${contactId}`);
  const p = householdStore.profile();
  const body = `Message from ${p.name} (via Suraksha): ${text.trim()}`;
  const base = { contact_id: contact.id, contact_name: contact.name };
  if (!twilioNotifier.canMessage || !contact.phone) {
    const why = !twilioNotifier.canMessage ? "Twilio not set" : `no phone number for ${contact.name}`;
    householdStore.addAlert({ kind: "message", title: `Message to ${contact.name} (simulated — ${why})`, detail: body, to: contact.name, channel: "simulated", ok: true, simulated: true });
    return { ...base, ok: true, simulated: true, detail: why };
  }
  const res = await twilioNotifier.sendMessage(contact.phone, body);
  householdStore.addAlert({ kind: "message", title: `Message to ${contact.name} ${res.ok ? "sent" : "failed"}`, detail: res.ok ? body : res.error ?? "failed", to: contact.name, channel: res.channel, ok: res.ok, simulated: false });
  return { ...base, ok: res.ok, simulated: false, detail: res.ok ? res.channel : res.error ?? "failed" };
}
