import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { careWsHub } from "./care/ws.js";
import { config } from "./config.js";
import { householdStore } from "./household/store.js";
import { llmStatus } from "./llm/index.js";
import { agentRouter } from "./routes/agent.js";
import { apiRouter } from "./routes/api.js";
import { careRouter } from "./routes/care.js";
import { householdRouter } from "./routes/household.js";
import { twilioRouter } from "./routes/twilio.js";
import { voiceRouter } from "./routes/voice.js";
import { escalationService } from "./services/escalation.js";
import { startTunnel } from "./services/tunnel.js";
import { twilioNotifier } from "./services/twilio.js";
import { wisprConfigured } from "./voice/wispr.js";
import { wsHub } from "./ws/hub.js";

const app = express();
app.set("trust proxy", true);
app.use(cors());
app.use(express.urlencoded({ extended: false })); // Twilio webhooks
app.use(express.json({ limit: "15mb" })); // base64 audio

app.get("/health", (_req, res) => res.json({ ok: true, service: "suraksha-api" }));
app.use("/api", apiRouter);
app.use("/api/voice", voiceRouter);
app.use("/api/agent", agentRouter);
app.use("/api/household", householdRouter);
app.use("/api/care", careRouter);
app.use("/api/twilio", twilioRouter);

app.use((_req, res) => res.status(404).json({ error: "not_found", message: "No such route" }));
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error("[http]", err.message);
  res.status(500).json({ error: "internal", message: err.message });
});

const server = createServer(app);
const wss = new WebSocketServer({ noServer: true });
const careWss = new WebSocketServer({ noServer: true });
wsHub.attach(wss);
careWsHub.attach(careWss);

server.on("upgrade", (req, socket, head) => {
  let pathname = "/";
  try {
    pathname = new URL(req.url ?? "/", "http://localhost").pathname;
  } catch {
    socket.destroy();
    return;
  }
  const target = pathname === "/ws" ? wss : pathname === "/care" ? careWss : null;
  if (!target) {
    socket.destroy();
    return;
  }
  target.handleUpgrade(req, socket, head, (ws) => target.emit("connection", ws, req));
});

server.listen(config.port, config.host, () => {
  const llm = llmStatus();
  console.log(
    [
      "",
      "  Suraksha API",
      `  http://${config.host}:${config.port}   ws: /ws (SOS)  /care (check-in)`,
      `  household: ${householdStore.profile().full_name} · data: ${config.dataDir}`,
      `  Wispr Flow: ${wisprConfigured() ? "key set" : "key not set (dictation bar still works)"}`,
      `  AI: ${llm.configured ? `${llm.provider} ${llm.model}` : "key not set (basic commands only)"}`,
      `  calls: ${twilioNotifier.ready ? "Twilio live" : "simulated (Twilio not set)"} · escalation ${escalationService.live ? "live" : "simulated"}`,
      "",
    ].join("\n")
  );
  void (async () => {
    const origin = await startTunnel();
    if (origin) await twilioNotifier.syncInboundWebhook();
  })();
});

function shutdown(signal: string) {
  console.log(`[server] ${signal} — shutting down`);
  escalationService.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
