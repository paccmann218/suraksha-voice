import type { WebSocket, WebSocketServer } from "ws";
import { sosOrchestrator } from "../sos/orchestrator.js";
import type { ClientMessage, ClientRole, ConversationTurn, ServerMessage, SessionEvent } from "../types.js";
import { WisprNotConfigured } from "../voice/wispr.js";

/** /ws WebSocket: the live SOS session (patient page, command center, family, watch). */
export class WsHub {
  private clients = new Map<WebSocket, ClientRole>();

  attach(wss: WebSocketServer): void {
    sosOrchestrator.wire({
      broadcast: (session) => this.broadcast({ type: "session", session }),
      onTranscriptDelta: (turn) => this.broadcastDelta(turn),
    });

    wss.on("connection", (socket) => {
      this.clients.set(socket, "dashboard");
      this.send(socket, { type: "session", session: sosOrchestrator.getSession() });
      socket.on("message", (raw) => void this.onMessage(socket, raw.toString()));
      socket.on("close", () => this.clients.delete(socket));
      socket.on("error", () => this.clients.delete(socket));
    });
  }

  private send(socket: WebSocket, msg: ServerMessage): void {
    try {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
    } catch (err) {
      console.warn("[ws] send failed:", (err as Error).message);
    }
  }

  private broadcast(msg: ServerMessage): void {
    for (const socket of this.clients.keys()) this.send(socket, msg);
  }

  private broadcastDelta(turn: ConversationTurn): void {
    const session: SessionEvent = sosOrchestrator.getSession();
    this.broadcast({ type: "transcript_delta", turn, session_id: session.session_id });
  }

  private async onMessage(socket: WebSocket, raw: string): Promise<void> {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      this.send(socket, { type: "error", message: "Invalid JSON" });
      return;
    }
    try {
      switch (msg.type) {
        case "hello":
          this.clients.set(socket, msg.role);
          this.send(socket, { type: "session", session: sosOrchestrator.getSession() });
          break;
        case "trigger":
          if (!["fall_detected", "simulated_fall", "manual_tap", "voice_distress"].includes(msg.trigger_type)) {
            throw new Error("Unknown trigger type");
          }
          await sosOrchestrator.handleTrigger(msg.trigger_type);
          break;
        case "patient_text":
          await sosOrchestrator.handlePatientText(msg.text, msg.language);
          break;
        case "patient_audio":
          await sosOrchestrator.handlePatientAudio(msg.audio_base64);
          break;
        case "confirm_arrival":
        case "family_arrived":
          await sosOrchestrator.confirmArrival();
          break;
        case "family_on_my_way":
          await sosOrchestrator.handleFamilyOnMyWay(msg.contact_id, "family page");
          break;
        case "reset":
          sosOrchestrator.reset();
          break;
        default:
          this.send(socket, { type: "error", message: "Unknown message type" });
      }
    } catch (err) {
      const e = err as Error & { code?: string };
      if (!(err instanceof WisprNotConfigured)) console.error("[ws]", e.message);
      this.send(socket, { type: "error", message: e.message, code: e.code });
    }
  }
}

export const wsHub = new WsHub();
