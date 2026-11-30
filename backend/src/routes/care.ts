import { Router } from "express";
import { checkinAgent } from "../care/checkinAgent.js";
import { checkinSession } from "../care/checkinSession.js";
import { buildDoctorView } from "../care/doctor.js";
import { householdStore } from "../household/store.js";
import { phoneCheckinMissing } from "../services/calls.js";
import { twilioNotifier } from "../services/twilio.js";
import { sendError } from "./api.js";

export const careRouter = Router();

careRouter.get("/session", (_req, res) => res.json(checkinSession.get()));
careRouter.get("/doctor", (_req, res) => res.json(buildDoctorView()));
careRouter.get("/checkins", (_req, res) => res.json(householdStore.checkins()));

careRouter.post("/start", (_req, res) => {
  checkinAgent.open();
  res.json(checkinSession.get());
});

careRouter.post("/field", (req, res) => {
  const changed = checkinSession.setFields([{ id: String(req.body?.id ?? ""), value: req.body?.value ?? null }], "tap");
  res.json({ changed, session: checkinSession.get() });
});

careRouter.post("/submit", (_req, res) => {
  try {
    res.json(checkinAgent.submitFromTap());
  } catch (err) {
    sendError(res, err, 409);
  }
});

careRouter.post("/cancel", (_req, res) => res.json(checkinSession.cancel()));

/**
 * Phone check-in: Twilio calls HER phone and runs today's check-in as a normal
 * call. Each answer is recorded and transcribed by Wispr Flow; the form on the
 * tablet fills live. Works on a basic feature phone.
 */
careRouter.post("/phone-checkin", async (_req, res) => {
  const p = householdStore.profile();
  const missing = phoneCheckinMissing();
  if (missing.length) {
    res.status(503).json({ error: "phone_checkin_not_ready", message: `Phone check-in needs: ${missing.join(", ")}.` });
    return;
  }
  const r = await twilioNotifier.callWithUrl(p.phone!, "/api/twilio/checkin/start");
  if (!r.ok) {
    res.status(502).json({ error: "call_failed", message: r.error });
    return;
  }
  householdStore.addAlert({ kind: "call", title: `Phone check-in call placed to ${p.name}`, detail: "Her spoken answers are transcribed by Wispr Flow and fill today's form.", to: p.name, channel: "voice", ok: true, simulated: false });
  res.json({ ok: true, sid: r.sid });
});
