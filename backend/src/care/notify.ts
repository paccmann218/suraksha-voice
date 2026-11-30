import { webOrigin } from "../config.js";
import { householdStore } from "../household/store.js";
import type { CheckInRecord, Contact } from "../household/types.js";
import { pick } from "../services/language.js";
import { twilioNotifier } from "../services/twilio.js";

/**
 * After a check-in:
 *   amber → WhatsApp/SMS to the doctor and the first family member
 *   red   → the same, plus an alert call to the first family member
 * Recipients come from the contact list by role. Without Twilio (or a number)
 * the alert is recorded as simulated so the dashboard shows exactly what would go out.
 */
export async function notifyCheckin(record: CheckInRecord): Promise<void> {
  if (record.risk === "green") return;
  const profile = householdStore.profile();
  const contacts = householdStore.contacts();
  const doctor = contacts.find((c) => c.role === "doctor");
  const family = contacts.find((c) => c.role === "family");
  const recipients = [doctor, family].filter((c): c is Contact => Boolean(c));

  const level = record.risk === "red" ? "URGENT" : "Review";
  const body = [
    `SURAKSHA ${level}: ${profile.full_name}, ${profile.age}`,
    `Today's check-in (${record.source === "voice" ? "by voice" : record.source}):`,
    ...record.reasons.slice(0, 5).map((r) => `• ${r}`),
    record.values.notes ? `In her words: "${record.values.notes}"` : "",
    `Dashboard: ${webOrigin()}/doctor`,
  ].filter(Boolean).join("\n");

  for (const c of recipients) {
    if (!c.phone || !twilioNotifier.canMessage) {
      householdStore.addAlert({
        kind: "checkin",
        title: `${level} sent to ${c.name}`,
        detail: body,
        to: c.name,
        channel: "simulated",
        ok: true,
        simulated: true,
      });
      continue;
    }
    const res = await twilioNotifier.sendMessage(c.phone, body);
    householdStore.addAlert({
      kind: "checkin",
      title: `${level} ${res.ok ? "sent" : "failed"} to ${c.name}`,
      detail: res.ok ? body : `${res.error}\n\n${body}`,
      to: c.name,
      channel: res.channel,
      ok: res.ok,
      simulated: false,
    });
  }

  if (record.risk === "red" && family) {
    const script = pick(profile.language, {
      hi: `${family.name} जी, सुरक्षा से ज़रूरी कॉल। ${profile.full_name} के आज के चेक-इन में चिंता की बात है: ${record.reasons.slice(0, 2).join(", ")}। कृपया उनसे अभी बात कीजिए।`,
      en: `${family.name}, this is an urgent call from Suraksha. ${profile.full_name}'s check-in today needs attention: ${record.reasons.slice(0, 2).join(", ")}. Please speak to her now.`,
    });
    if (family.phone && twilioNotifier.canCall) {
      const res = await twilioNotifier.callScript(family.phone, script, profile.language);
      householdStore.addAlert({ kind: "call", title: `Urgent call ${res.ok ? "placed" : "failed"} to ${family.name}`, detail: res.ok ? script : `${res.error}`, to: family.name, channel: "voice", ok: res.ok, simulated: false });
    } else {
      householdStore.addAlert({ kind: "call", title: `Urgent call to ${family.name}`, detail: script, to: family.name, channel: "simulated", ok: true, simulated: true });
    }
  }
}
