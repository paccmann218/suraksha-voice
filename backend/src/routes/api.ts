import { Router, type Response } from "express";
import { config } from "../config.js";
import { llmStatus } from "../llm/index.js";
import { phoneCheckinMissing } from "../services/calls.js";
import { escalationService } from "../services/escalation.js";
import { twilioNotifier } from "../services/twilio.js";
import { sosOrchestrator } from "../sos/orchestrator.js";
import type { TriggerType } from "../types.js";
import { wisprConfigured, wisprLanguages } from "../voice/wispr.js";

const TRIGGERS: TriggerType[] = ["fall_detected", "simulated_fall", "manual_tap", "voice_distress"];

export function sendError(res: Response, err: unknown, status = 500): void {
  const e = err as Error & { code?: string; status?: number };
  const code = e.code;
  const http = code === "wispr_key_not_set" || code === "llm_key_not_set" ? 503 : e.status && e.status >= 400 && e.status < 600 ? e.status : status;
  res.status(http).json({ error: code ?? "error", message: e.message ?? String(err) });
}

export const apiRouter = Router();

apiRouter.get("/health", (_req, res) => {
  res.json({ ok: true, service: "suraksha-api" });
});

/** Which keys are set — the UI shows "… key not set" from this. */
apiRouter.get("/status", (_req, res) => {
  res.json({
    wispr: { configured: wisprConfigured(), mode: config.wisprMode, languages: wisprLanguages() },
    llm: llmStatus(),
    twilio: twilioNotifier.status(),
    escalation: { mode: escalationService.live ? "live" : "simulated", ack_timeout_ms: escalationService.live ? config.escalationAckTimeoutMs : config.simulatedAckTimeoutMs },
    fall_no_response_ms: config.fallNoResponseMs,
    phone_checkin: { ready: phoneCheckinMissing().length === 0, missing: phoneCheckinMissing() },
    // Every spoken path — web mic, watch, phone calls — is transcribed by Wispr Flow.
    speech_paths: ["web mic → Wispr Flow API", "Wispr Flow app → dictation bar", "watch audio → Wispr Flow API", "phone calls → Twilio recording → Wispr Flow API"],
  });
});

// ── SOS ───────────────────────────────────────────────
apiRouter.get("/session", (_req, res) => {
  res.json(sosOrchestrator.getSession());
});

apiRouter.post("/trigger", async (req, res) => {
  const trigger = req.body?.trigger_type as TriggerType;
  if (!TRIGGERS.includes(trigger)) {
    res.status(400).json({ error: "bad_trigger", message: `trigger_type must be one of ${TRIGGERS.join(", ")}` });
    return;
  }
  try {
    res.json(await sosOrchestrator.handleTrigger(trigger, req.body?.utterance));
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.post("/patient/text", async (req, res) => {
  const text = String(req.body?.text ?? "").trim();
  if (!text) {
    res.status(400).json({ error: "text_required", message: "text required" });
    return;
  }
  try {
    res.json(await sosOrchestrator.handlePatientText(text, req.body?.language));
  } catch (err) {
    sendError(res, err, 409);
  }
});

apiRouter.post("/family/on-my-way", async (req, res) => {
  try {
    res.json(await sosOrchestrator.handleFamilyOnMyWay(req.body?.contact_id, "family page"));
  } catch (err) {
    sendError(res, err, 409);
  }
});

apiRouter.post(["/family/arrived", "/confirm-arrival"], async (_req, res) => {
  try {
    res.json(await sosOrchestrator.confirmArrival());
  } catch (err) {
    sendError(res, err, 409);
  }
});

apiRouter.post("/reset", (_req, res) => {
  res.json(sosOrchestrator.reset());
});
