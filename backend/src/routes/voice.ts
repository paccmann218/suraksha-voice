import { randomUUID } from "node:crypto";
import { Router } from "express";
import { householdStore } from "../household/store.js";
import { householdDictionary } from "../voice/context.js";
import { agentTurn } from "../agent/router.js";
import { sanitizeSurface } from "../agent/surface.js";
import { mintClientToken, transcribe, warmup, type WisprContextInput } from "../voice/wispr.js";
import { sendError } from "./api.js";


export const voiceRouter = Router();

/**
 * POST /api/voice/transcribe
 * { audio_base64 (16 kHz mono WAV), surface_text?, focused?, conversation? }
 * → { text, detected_language, total_time_ms }
 */
voiceRouter.post("/transcribe", async (req, res) => {
  const audio = String(req.body?.audio_base64 ?? "");
  if (!audio) {
    res.status(400).json({ error: "no_audio", message: "audio_base64 required" });
    return;
  }
  const p = householdStore.profile();
  const ctx: WisprContextInput = {
    surfaceText: typeof req.body?.surface_text === "string" ? req.body.surface_text : undefined,
    focused: req.body?.focused ?? undefined,
    conversation: Array.isArray(req.body?.conversation) ? req.body.conversation : undefined,
    dictionary: householdDictionary(),
    userFirstName: p.name,
    userLastName: p.full_name.split(" ").slice(1).join(" ") || undefined,
  };
  try {
    res.json(await transcribe(audio, ctx));
  } catch (err) {
    sendError(res, err, 502);
  }
});

/**
 * POST /api/voice/turn — the whole voice loop in one round trip:
 * her audio → Wispr Flow (with page context) → the agent → reply + actions.
 */
voiceRouter.post("/turn", async (req, res) => {
  const audio = String(req.body?.audio_base64 ?? "");
  if (!audio) {
    res.status(400).json({ error: "no_audio", message: "audio_base64 required" });
    return;
  }
  const p = householdStore.profile();
  const conversation = Array.isArray(req.body?.conversation) ? req.body.conversation.slice(-8) : [];
  try {
    const t0 = Date.now();
    const transcript = await transcribe(audio, {
      surfaceText: typeof req.body?.surface_text === "string" ? req.body.surface_text : undefined,
      focused: req.body?.focused ?? undefined,
      conversation,
      dictionary: householdDictionary(),
      userFirstName: p.name,
      userLastName: p.full_name.split(" ").slice(1).join(" ") || undefined,
    });
    const wispr_ms = Date.now() - t0;
    if (!transcript.text) {
      res.json({ transcript, wispr_ms, reply: null });
      return;
    }
    const reply = await agentTurn({
      text: transcript.text,
      source: "wispr_api",
      detected_language: transcript.detected_language,
      surface: sanitizeSurface(req.body?.surface),
      conversation: conversation.filter((m: { role?: string; content?: unknown }) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string"),
    });
    res.json({ transcript, wispr_ms, reply });
  } catch (err) {
    sendError(res, err, 502);
  }
});

/** Short-lived Wispr client token so the browser can stream to client_ws directly. */
voiceRouter.post("/token", async (_req, res) => {
  try {
    res.json({ ...(await mintClientToken(`suraksha-${randomUUID().slice(0, 8)}`)), dictionary: householdDictionary() });
  } catch (err) {
    sendError(res, err, 502);
  }
});

voiceRouter.post("/warmup", async (_req, res) => {
  res.json({ ok: await warmup() });
});
