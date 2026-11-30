import { Router, type Request, type Response } from "express";
import { checkinAgent } from "../care/checkinAgent.js";
import { checkinSession } from "../care/checkinSession.js";
import { householdStore } from "../household/store.js";
import { escalationService } from "../services/escalation.js";
import { escapeXml, alertRetryTwiml, recordVerb, say, twilioNotifier, twiml } from "../services/twilio.js";
import { sessionStore } from "../state/sessionStore.js";
import { sosOrchestrator } from "../sos/orchestrator.js";
import { checkinWisprContext, familyReplyWisprContext } from "../voice/context.js";
import { classifyFamilyReply, transcribePhoneRecording } from "../voice/phone.js";
import { wisprConfigured } from "../voice/wispr.js";

/**
 * Twilio webhooks (need PUBLIC_URL so Twilio can reach them). Every spoken
 * answer on a phone call is recorded and transcribed by Wispr Flow:
 *   POST /api/twilio/voice/ack        alert call keypad (1 = going, 2 = can't)
 *   POST /api/twilio/voice/reply      alert call — the contact SAID their answer (Wispr Flow)
 *   POST /api/twilio/voice/status     call status → unanswered calls advance the chain
 *   POST /api/twilio/inbound          SMS/WhatsApp replies (YES / NO / ARRIVED, Hindi too)
 *   POST /api/twilio/checkin/start    phone check-in: ask the first question
 *   POST /api/twilio/checkin/turn     phone check-in: her answer → Wispr Flow → form → next question
 *   POST /api/twilio/checkin/prompt   phone check-in: she was silent, ask again
 */
export const twilioRouter = Router();

const lang = () => householdStore.profile().language;
const hi = () => lang().startsWith("hi");
const xml = (res: Response, body: string) => res.type("text/xml").send(body);

function guard(req: Request, res: Response): boolean {
  if (twilioNotifier.validate(req)) return true;
  console.warn(`[twilio] rejected webhook with bad signature: ${req.originalUrl}`);
  res.status(403).type("text/plain").send("invalid signature");
  return false;
}

async function ackIndex(index: number, via: string): Promise<boolean> {
  const hop = sosOrchestrator.getSession().escalation_chain[index];
  if (!hop) return false;
  try {
    await sosOrchestrator.handleFamilyOnMyWay(hop.contact_id, via);
    return true;
  } catch (err) {
    console.error(`[twilio] ack via ${via} failed:`, (err as Error).message);
    return false;
  }
}

// ── Alert calls ──────────────────────────────────────────────────────────

twilioRouter.post("/voice/ack", (req, res) => {
  if (!guard(req, res)) return;
  const to = String(req.body?.To ?? req.body?.Called ?? "");
  const digits = String(req.body?.Digits ?? "").trim();
  const index = escalationService.indexForPhone(to);

  if (digits === "1" && index >= 0) {
    xml(res, twiml(say(hi() ? "धन्यवाद। हमने उन्हें बता दिया है कि आप आ रहे हैं। कृपया अभी जाइए।" : "Thank you. We've told her you are on your way. Please go now.", lang()), "<Hangup/>"));
    void ackIndex(index, "keypad");
    return;
  }
  if (digits === "2" && index >= 0) {
    xml(res, twiml(say(hi() ? "ठीक है। हम अगले व्यक्ति को कॉल कर रहे हैं।" : "Okay. We will call the next person.", lang()), "<Hangup/>"));
    escalationService.decline(index, "keypad");
    return;
  }
  xml(res, twiml(say(hi() ? "माफ़ कीजिए, समझ नहीं आया।" : "Sorry, we didn't get that.", lang()), "<Hangup/>"));
});

/** The contact answered the alert call out loud → Wispr Flow → going / can't / unclear. */
twilioRouter.post("/voice/reply", async (req, res) => {
  if (!guard(req, res)) return;
  const to = String(req.body?.To ?? req.body?.Called ?? "");
  const recordingUrl = String(req.body?.RecordingUrl ?? "");
  const recordingSid = String(req.body?.RecordingSid ?? "") || undefined;
  const attempt = Number(req.query.attempt ?? 1);
  const index = escalationService.indexForPhone(to);
  const hop = index >= 0 ? sessionStore.get().escalation_chain[index] : undefined;

  if (!hop || !recordingUrl) {
    xml(res, twiml(say(hi() ? "धन्यवाद।" : "Thank you.", lang()), "<Hangup/>"));
    return;
  }
  if (!wisprConfigured()) {
    xml(res, twiml(say(hi() ? "बोला हुआ जवाब अभी उपलब्ध नहीं है। कृपया 1 या 2 दबाइए।" : "Spoken replies aren't available right now. Please press 1 or 2.", lang()), "<Hangup/>"));
    return;
  }

  try {
    const t = await transcribePhoneRecording(recordingUrl, familyReplyWisprContext(hop.contact_name), recordingSid);
    const decision = classifyFamilyReply(t.text);
    escalationService.annotate(
      index,
      t.text ? `said “${t.text}” (Wispr Flow)` : "said nothing clear",
      `${hop.contact_name} said “${t.text || "…"}” on the call (Wispr Flow) → ${decision}`
    );

    if (decision === "yes") {
      xml(res, twiml(say(hi() ? `धन्यवाद। मैंने सुना: ${t.text}। हमने उन्हें बता दिया है कि आप आ रहे हैं।` : `Thank you. I heard: ${t.text}. We've told her you are on your way.`, lang()), "<Hangup/>"));
      void ackIndex(index, "spoken reply (Wispr Flow)");
      return;
    }
    if (decision === "no") {
      xml(res, twiml(say(hi() ? "ठीक है, समझ गए। हम अगले व्यक्ति को कॉल कर रहे हैं।" : "Okay, understood. We'll call the next person.", lang()), "<Hangup/>"));
      escalationService.decline(index, "spoken reply (Wispr Flow)");
      return;
    }
    if (attempt < 2) {
      xml(res, alertRetryTwiml(t.text, lang()));
      return;
    }
    xml(res, twiml(say(hi() ? "ठीक है, हम अगले व्यक्ति को कॉल कर रहे हैं।" : "Okay, we will try the next person.", lang()), "<Hangup/>"));
    escalationService.decline(index, "unclear spoken reply");
  } catch (err) {
    console.error("[twilio] spoken reply failed:", (err as Error).message);
    xml(res, twiml(say(hi() ? "माफ़ कीजिए, सुन नहीं पाए। कृपया 1 दबाइए अगर आप जा रहे हैं।" : "Sorry, we couldn't hear that. Press 1 if you are going.", lang())));
  }
});

twilioRouter.post("/voice/status", (req, res) => {
  if (!guard(req, res)) return;
  const sid = String(req.body?.CallSid ?? "");
  const status = String(req.body?.CallStatus ?? "");
  console.log(`[twilio] call ${sid} → ${status}`);
  escalationService.onCallStatus(sid, status);
  res.sendStatus(204);
});

twilioRouter.post("/inbound", async (req, res) => {
  if (!guard(req, res)) return;
  const from = String(req.body?.From ?? "");
  const body = String(req.body?.Body ?? "").trim();
  const index = escalationService.indexForPhone(from);
  let reply = "Suraksha here. Reply YES if you are going to her, NO if you can't.";

  if (index >= 0 && classifyFamilyReply(body) === "yes") {
    reply = (await ackIndex(index, "reply")) ? "Thank you — she has been told you are on your way." : reply;
  } else if (index >= 0 && classifyFamilyReply(body) === "no") {
    escalationService.decline(index, "reply");
    reply = "Okay — we are contacting the next person.";
  } else if (/^(arrived|reached|pahunch|पहुँच|aa gaya|aa gayi)/i.test(body)) {
    try {
      await sosOrchestrator.confirmArrival();
      reply = "Thank you. The alert is closed.";
    } catch {
      /* no active alert */
    }
  }
  xml(res, twiml(`<Message>${escapeXml(reply)}</Message>`));
});

// ── Phone check-in: the whole daily form over an ordinary call ─────────────
// No smartphone needed: she talks, Twilio records each answer, Wispr Flow
// transcribes it, the check-in agent fills the same form the tablet shows.

const TURN = "/api/twilio/checkin/turn";

function askAndRecord(text: string, prompts = 0): string {
  return twiml(
    say(text, lang()),
    recordVerb(TURN, { maxLength: 15, timeout: 4 }),
    `<Redirect method="POST">/api/twilio/checkin/prompt?n=${prompts + 1}</Redirect>`
  );
}

function lastAgentLine(): string {
  return checkinSession.get().transcript.filter((t) => t.speaker === "agent").at(-1)?.text ?? "";
}

twilioRouter.post("/checkin/start", (req, res) => {
  if (!guard(req, res)) return;
  const opening = checkinAgent.open("phone") || lastAgentLine();
  xml(res, askAndRecord(opening));
});

twilioRouter.post("/checkin/prompt", (req, res) => {
  if (!guard(req, res)) return;
  const n = Number(req.query.n ?? 1);
  if (n > 2 || !checkinSession.isActive()) {
    xml(res, twiml(say(hi() ? "ठीक है, मैं बाद में फिर फ़ोन करूँगी। अपना ध्यान रखिए।" : "Okay, I'll call again later. Take care.", lang()), "<Hangup/>"));
    return;
  }
  const again = hi() ? `आप वहाँ हैं? ${lastAgentLine()}` : `Are you there? ${lastAgentLine()}`;
  xml(res, askAndRecord(again, n));
});

twilioRouter.post("/checkin/turn", async (req, res) => {
  if (!guard(req, res)) return;
  const recordingUrl = String(req.body?.RecordingUrl ?? "");
  const recordingSid = String(req.body?.RecordingSid ?? "") || undefined;
  if (!recordingUrl) {
    xml(res, askAndRecord(lastAgentLine()));
    return;
  }
  try {
    const t = await transcribePhoneRecording(recordingUrl, checkinWisprContext("over a phone call"), recordingSid);
    if (!t.text) {
      xml(res, askAndRecord(hi() ? `माफ़ कीजिए, सुनाई नहीं दिया। ${lastAgentLine()}` : `Sorry, I didn't hear that. ${lastAgentLine()}`));
      return;
    }
    const out = await checkinAgent.handle(t.text, { language: t.detected_language ?? undefined, source: "phone" });
    if (out.submitted) {
      xml(res, twiml(say(out.say, lang()), say(hi() ? "नमस्ते, अपना ध्यान रखिए।" : "Goodbye, take care.", lang()), "<Hangup/>"));
      return;
    }
    xml(res, askAndRecord(out.say));
  } catch (err) {
    console.error("[twilio] phone check-in turn failed:", (err as Error).message);
    xml(res, askAndRecord(hi() ? `एक बार फिर बोलिए। ${lastAgentLine()}` : `Please say that once more. ${lastAgentLine()}`));
  }
});
