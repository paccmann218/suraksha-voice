import { Router } from "express";
import { agentTurn, type AgentTurnInput } from "../agent/router.js";
import { sanitizeSurface } from "../agent/surface.js";
import { sendError } from "./api.js";

export const agentRouter = Router();

/** POST /api/agent/turn — one utterance (from Wispr, the dictation bar, or typing) → reply + actions. */
agentRouter.post("/turn", async (req, res) => {
  const text = String(req.body?.text ?? "").trim();
  if (!text) {
    res.status(400).json({ error: "text_required", message: "text required" });
    return;
  }
  const sources: AgentTurnInput["source"][] = ["wispr_api", "wispr_dictation", "typed", "watch"];
  const source = sources.includes(req.body?.source) ? req.body.source : "typed";
  const conversation = Array.isArray(req.body?.conversation)
    ? (req.body.conversation as Array<{ role: string; content: unknown }>)
        .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
        .slice(-8)
        .map((m) => ({ role: m.role as "user" | "assistant", content: String(m.content).slice(0, 500) }))
    : [];
  try {
    const reply = await agentTurn({
      text: text.slice(0, 1000),
      source,
      detected_language: typeof req.body?.detected_language === "string" ? req.body.detected_language : null,
      surface: sanitizeSurface(req.body?.surface),
      conversation,
    });
    res.json(reply);
  } catch (err) {
    sendError(res, err);
  }
});
