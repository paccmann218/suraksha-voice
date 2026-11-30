import { z } from "zod";
import { householdStore } from "../household/store.js";
import { generateJson } from "../llm/index.js";
import { ROUTES, type Surface } from "./surface.js";

export const NavSchema = z.object({
  say: z.string().describe("Short spoken reply in her language saying what you did or asking one question."),
  actions: z
    .array(
      z.object({
        type: z.enum(["navigate", "set_field", "click", "start_checkin", "trigger_sos", "call_contact", "message_contact"]),
        route: z.string().nullable().describe("navigate: one of the known routes"),
        field_id: z.string().nullable().describe("set_field: a field id from the page"),
        value: z.string().nullable().describe("set_field: an option for choice fields, digits for numbers, text otherwise"),
        action_id: z.string().nullable().describe("click: an action id from the page"),
        contact_id: z.string().nullable().describe("call_contact / message_contact: a contact id"),
        text: z.string().nullable().describe("message_contact: the message, in her words"),
      })
    )
    .describe("Steps to take, in order. Empty when only answering."),
});

export type NavOutput = z.infer<typeof NavSchema>;

export async function runNavigator(text: string, surface: Surface, conversation: Array<{ role: "user" | "assistant"; content: string }>): Promise<NavOutput> {
  const p = householdStore.profile();
  const contacts = householdStore.contacts();
  const system = [
    `You are Suraksha, a voice agent that operates this website for ${p.full_name} (${p.age}) and her family. People speak; you act on the page for them so nobody has to type, tap or fill forms.`,
    "Known pages:",
    ...Object.entries(ROUTES).map(([r, d]) => `- ${r}: ${d}`),
    "Contacts (use these ids):",
    ...contacts.map((c) => `- ${c.id}: ${c.name} (${c.relation}, ${c.role})`),
    "Rules:",
    "- To fill a form on the current page, emit set_field with exact field ids and option values from the page. Fill every value the speaker gave in one go.",
    "- To press a button on the page, emit click with an action id from the page. Never invent ids.",
    "- 'Start my check-in' / health questions about today → start_checkin. Opening a page → navigate.",
    "- 'Call/phone X' → call_contact. 'Tell X that …' / 'X ko bata do …' → message_contact with her words.",
    "- Anything that sounds like a medical emergency (fell, can't get up, chest pain, can't breathe) → trigger_sos.",
    "- Reply in the speaker's language (Hindi in Devanagari for Hindi/Hinglish, otherwise simple English). At most two short sentences. Say what you did; don't claim a call or message succeeded — the system reports that.",
  ].join("\n");

  const page = [
    `Current page: ${surface.route} — ${surface.title}`,
    surface.summary ? `What's on screen: ${surface.summary}` : "",
    surface.fields?.length
      ? `Fields:\n${surface.fields.map((f) => `- ${f.id} (${f.label}, ${f.type}${f.options ? ` options=[${f.options.join("|")}]` : ""}${f.min !== undefined ? ` min=${f.min}` : ""}${f.max !== undefined ? ` max=${f.max}` : ""}) = ${f.value ?? "empty"}`).join("\n")}`
      : "No form fields on this page.",
    surface.actions?.length ? `Buttons:\n${surface.actions.map((a) => `- ${a.id}: ${a.label}${a.hint ? ` (${a.hint})` : ""}`).join("\n")}` : "",
  ].filter(Boolean).join("\n");

  const history = conversation.slice(-6).map((m) => `${m.role === "user" ? "Them" : "You"}: ${m.content}`).join("\n");

  return generateJson({
    label: "navigator",
    schema: NavSchema,
    system,
    messages: [{ role: "user", content: `${page}\n\nRecent conversation:\n${history || "(none)"}\n\nThey just said: "${text}"` }],
  });
}
