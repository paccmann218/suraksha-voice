import type { Request } from "express";
import twilio from "twilio";
import { config } from "../config.js";

export type Channel = "voice" | "sms" | "whatsapp";

export interface NotifyResult {
  ok: boolean;
  channel: Channel;
  sid?: string;
  error?: string;
}

/** "+91 98450 12345" → "+919845012345" */
export function normalizeE164(raw: string): string {
  const cleaned = raw.trim().replace(/^whatsapp:/i, "").replace(/[^\d+]/g, "");
  if (!cleaned) return "";
  return cleaned.startsWith("+") ? cleaned : `+${cleaned}`;
}

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Twilio <Say> language for our two template languages. */
function sayLanguage(lang: string): string {
  return lang.toLowerCase().startsWith("hi") ? "hi-IN" : "en-IN";
}

export function say(text: string, lang = "en-IN"): string {
  return `<Say voice="${escapeXml(config.twilioVoiceName)}" language="${sayLanguage(lang)}">${escapeXml(text)}</Say>`;
}

export function twiml(...parts: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${parts.join("")}</Response>`;
}

function callbackUrl(pathname: string): string | null {
  return config.publicUrl ? `${config.publicUrl}${pathname}` : null;
}

/** <Record> whose audio is transcribed by Wispr Flow at `action`. */
export function recordVerb(action: string, opts: { maxLength?: number; timeout?: number; beep?: boolean } = {}): string {
  return `<Record action="${escapeXml(action)}" method="POST" maxLength="${opts.maxLength ?? 8}" timeout="${opts.timeout ?? 3}" playBeep="${opts.beep === false ? "false" : "true"}" trim="trim-silence"/>`;
}

const hiLang = (lang: string) => lang.toLowerCase().startsWith("hi");

/**
 * Alert call. The contact can answer by keypad (1 going / 2 can't) OR just say
 * it after the beep — the recording is transcribed by Wispr Flow
 * (/api/twilio/voice/reply). Without a public URL Twilio can't call back, so
 * the alert simply repeats.
 */
export function alertTwiml(script: string, lang: string): string {
  const ack = callbackUrl("/api/twilio/voice/ack");
  const reply = callbackUrl("/api/twilio/voice/reply");
  if (!ack || !reply) {
    return twiml(say(script, lang), say(script, lang));
  }
  const prompt = hiLang(lang)
    ? "जा रहे हैं तो 1 दबाइए, नहीं जा सकते तो 2। या बीप के बाद बस बोलिए — जैसे, हाँ मैं आ रहा हूँ।"
    : "Press 1 if you are going, 2 if you cannot. Or after the beep, just say it — for example, yes, I'm on my way.";
  return twiml(
    `<Gather input="dtmf" numDigits="1" timeout="3" action="${escapeXml(ack)}" method="POST">${say(`${script} ${prompt}`, lang)}</Gather>`,
    recordVerb(reply, { maxLength: 8, timeout: 4 }),
    say(hiLang(lang) ? "कोई जवाब नहीं मिला। हम अगले व्यक्ति को कॉल कर रहे हैं।" : "No answer received. We will try the next person.", lang)
  );
}

/** Ask again on the alert call after an unclear spoken reply. */
export function alertRetryTwiml(heard: string, lang: string): string {
  const ack = callbackUrl("/api/twilio/voice/ack");
  const reply = callbackUrl("/api/twilio/voice/reply?attempt=2");
  const line = hiLang(lang)
    ? `मैंने सुना: ${heard || "कुछ नहीं"}। क्या आप जा रहे हैं? 1 दबाइए या बीप के बाद हाँ या ना बोलिए।`
    : `I heard: ${heard || "nothing"}. Are you going to her? Press 1, or after the beep say yes or no.`;
  if (!ack || !reply) return twiml(say(line, lang));
  return twiml(
    `<Gather input="dtmf" numDigits="1" timeout="3" action="${escapeXml(ack)}" method="POST">${say(line, lang)}</Gather>`,
    recordVerb(reply, { maxLength: 6, timeout: 4 }),
    say(hiLang(lang) ? "ठीक है, हम अगले व्यक्ति को कॉल कर रहे हैं।" : "Okay, we will try the next person.", lang)
  );
}

export class TwilioNotifier {
  private client: ReturnType<typeof twilio> | null = null;

  constructor() {
    if (config.twilioAccountSid && config.twilioAuthToken) {
      this.client = twilio(config.twilioAccountSid, config.twilioAuthToken);
      console.log(
        `[twilio] live · voice=${config.twilioVoiceFrom || "-"} sms=${config.twilioSmsFrom || "-"} whatsapp=${config.twilioWhatsappFrom || "-"} publicUrl=${config.publicUrl || "(none: no press-1 / status callbacks)"}`
      );
    } else {
      console.warn("[twilio] TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN not set — calls and messages are simulated");
    }
  }

  get ready(): boolean {
    return Boolean(this.client);
  }

  get canCall(): boolean {
    return Boolean(this.client && config.twilioVoiceFrom);
  }

  get canMessage(): boolean {
    return Boolean(this.client && (config.twilioWhatsappFrom || config.twilioSmsFrom || config.twilioVoiceFrom));
  }

  status() {
    return {
      configured: this.ready,
      voice: Boolean(config.twilioVoiceFrom),
      sms: Boolean(config.twilioSmsFrom || config.twilioVoiceFrom),
      whatsapp: Boolean(config.twilioWhatsappFrom),
      public_url: Boolean(config.publicUrl),
      voice_name: config.twilioVoiceName,
    };
  }

  /** Outbound alert call. Status callbacks let an unanswered call advance the chain at once. */
  async callAlert(to: string, script: string, lang: string): Promise<NotifyResult> {
    if (!this.client) return { ok: false, channel: "voice", error: "Twilio not configured" };
    if (!config.twilioVoiceFrom) return { ok: false, channel: "voice", error: "TWILIO_VOICE_FROM not set" };
    const dest = normalizeE164(to);
    if (!dest) return { ok: false, channel: "voice", error: "No phone number" };
    const status = callbackUrl("/api/twilio/voice/status");
    try {
      const call = await this.client.calls.create({
        from: normalizeE164(config.twilioVoiceFrom),
        to: dest,
        twiml: alertTwiml(script, lang),
        timeout: 25,
        ...(status
          ? { statusCallback: status, statusCallbackMethod: "POST", statusCallbackEvent: ["completed"] }
          : {}),
      });
      return { ok: true, channel: "voice", sid: call.sid };
    } catch (err) {
      return { ok: false, channel: "voice", error: (err as Error).message };
    }
  }

  /** Call whose TwiML is served by one of our webhooks (the phone check-in). */
  async callWithUrl(to: string, pathname: string): Promise<NotifyResult> {
    if (!this.client) return { ok: false, channel: "voice", error: "Twilio not configured" };
    if (!config.twilioVoiceFrom) return { ok: false, channel: "voice", error: "TWILIO_VOICE_FROM not set" };
    const url = callbackUrl(pathname);
    if (!url) return { ok: false, channel: "voice", error: "PUBLIC_URL not set (Twilio must reach this server)" };
    const dest = normalizeE164(to);
    if (!dest) return { ok: false, channel: "voice", error: "No phone number" };
    try {
      const call = await this.client.calls.create({ from: normalizeE164(config.twilioVoiceFrom), to: dest, url, method: "POST" });
      return { ok: true, channel: "voice", sid: call.sid };
    } catch (err) {
      return { ok: false, channel: "voice", error: (err as Error).message };
    }
  }

  /** One-way informational call (doctor review, reminders). */
  async callScript(to: string, script: string, lang: string): Promise<NotifyResult> {
    if (!this.client) return { ok: false, channel: "voice", error: "Twilio not configured" };
    if (!config.twilioVoiceFrom) return { ok: false, channel: "voice", error: "TWILIO_VOICE_FROM not set" };
    const dest = normalizeE164(to);
    if (!dest) return { ok: false, channel: "voice", error: "No phone number" };
    try {
      const call = await this.client.calls.create({
        from: normalizeE164(config.twilioVoiceFrom),
        to: dest,
        twiml: twiml(say(script, lang), say(script, lang)),
      });
      return { ok: true, channel: "voice", sid: call.sid };
    } catch (err) {
      return { ok: false, channel: "voice", error: (err as Error).message };
    }
  }

  /**
   * "Priya ko phone lagao": ring HER phone first; when she picks up, <Dial>
   * connects her to the contact. Twilio pays both legs; nobody types a number.
   */
  async bridgeCall(patientPhone: string, contactPhone: string, contactName: string, lang: string): Promise<NotifyResult> {
    if (!this.client) return { ok: false, channel: "voice", error: "Twilio not configured" };
    if (!config.twilioVoiceFrom) return { ok: false, channel: "voice", error: "TWILIO_VOICE_FROM not set" };
    const from = normalizeE164(config.twilioVoiceFrom);
    const patient = normalizeE164(patientPhone);
    const contact = normalizeE164(contactPhone);
    if (!patient || !contact) return { ok: false, channel: "voice", error: "Missing phone number" };
    const intro = lang.toLowerCase().startsWith("hi")
      ? `${contactName} को फ़ोन लगा रहे हैं। लाइन पर रहिए।`
      : `Connecting you to ${contactName}. Please stay on the line.`;
    try {
      const call = await this.client.calls.create({
        from,
        to: patient,
        twiml: twiml(say(intro, lang), `<Dial callerId="${escapeXml(from)}" timeout="30">${escapeXml(contact)}</Dial>`),
      });
      return { ok: true, channel: "voice", sid: call.sid };
    } catch (err) {
      return { ok: false, channel: "voice", error: (err as Error).message };
    }
  }

  /** WhatsApp when a sender is configured, otherwise SMS. */
  async sendMessage(to: string, body: string): Promise<NotifyResult> {
    if (!this.client) return { ok: false, channel: "sms", error: "Twilio not configured" };
    const dest = normalizeE164(to);
    if (!dest) return { ok: false, channel: "sms", error: "No phone number" };
    if (config.twilioWhatsappFrom) {
      try {
        const msg = await this.client.messages.create({
          from: config.twilioWhatsappFrom.startsWith("whatsapp:") ? config.twilioWhatsappFrom : `whatsapp:${normalizeE164(config.twilioWhatsappFrom)}`,
          to: `whatsapp:${dest}`,
          body,
        });
        return { ok: true, channel: "whatsapp", sid: msg.sid };
      } catch (err) {
        console.warn("[twilio] WhatsApp failed, trying SMS:", (err as Error).message);
      }
    }
    const smsFrom = config.twilioSmsFrom || config.twilioVoiceFrom;
    if (!smsFrom) return { ok: false, channel: "sms", error: "No WhatsApp or SMS sender configured" };
    try {
      const msg = await this.client.messages.create({ from: normalizeE164(smsFrom), to: dest, body });
      return { ok: true, channel: "sms", sid: msg.sid };
    } catch (err) {
      return { ok: false, channel: "sms", error: (err as Error).message };
    }
  }

  /**
   * Verify X-Twilio-Signature. Only possible when we know the public URL Twilio
   * called; without PUBLIC_URL Twilio can't reach us anyway, so allow (dev).
   */
  validate(req: Request): boolean {
    if (!config.publicUrl || !config.twilioAuthToken) return true;
    const signature = String(req.headers["x-twilio-signature"] ?? "");
    const url = `${config.publicUrl}${req.originalUrl}`;
    return twilio.validateRequest(config.twilioAuthToken, signature, url, req.body ?? {});
  }

  /** Opt-in only (TWILIO_SYNC_WEBHOOKS=true): point the number's SMS webhook at us. */
  async syncInboundWebhook(): Promise<void> {
    if (!this.client || !config.twilioSyncWebhooks || !config.publicUrl) return;
    const number = normalizeE164(config.twilioSmsFrom || config.twilioVoiceFrom);
    if (!number) return;
    const smsUrl = `${config.publicUrl}/api/twilio/inbound`;
    try {
      const [target] = await this.client.incomingPhoneNumbers.list({ phoneNumber: number, limit: 1 });
      if (!target) return;
      await this.client.incomingPhoneNumbers(target.sid).update({ smsUrl, smsMethod: "POST" });
      console.log(`[twilio] inbound SMS webhook → ${smsUrl}`);
    } catch (err) {
      console.error("[twilio] could not sync inbound webhook:", (err as Error).message);
    }
  }
}

export const twilioNotifier = new TwilioNotifier();
