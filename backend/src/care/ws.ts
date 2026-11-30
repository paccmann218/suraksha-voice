import type { WebSocket, WebSocketServer } from "ws";
import { householdStore } from "../household/store.js";
import type { CareTurn } from "../household/types.js";
import { checkinWisprContext } from "../voice/context.js";
import { transcribe, WisprNotConfigured } from "../voice/wispr.js";
import { checkinAgent } from "./checkinAgent.js";
import { checkinSession } from "./checkinSession.js";
import { buildDoctorView } from "./doctor.js";
import type { CareClientMessage, CareServerMessage } from "./types.js";

/** /care WebSocket: the live check-in form + doctor dashboard (web and watch). */
export class CareWsHub {
  private clients = new Map<WebSocket, "patient" | "doctor" | "watch">();

  attach(wss: WebSocketServer): void {
    checkinSession.subscribe((session) => this.broadcast({ type: "care_session", session }));
    householdStore.subscribe(() => this.broadcast({ type: "care_doctor", view: buildDoctorView() }));
    checkinAgent.wire((turn: CareTurn) => this.broadcast({ type: "care_turn", turn }));

    wss.on("connection", (socket) => {
      this.clients.set(socket, "doctor");
      this.send(socket, { type: "care_session", session: checkinSession.get() });
      this.send(socket, { type: "care_doctor", view: buildDoctorView() });
      socket.on("message", (raw) => void this.onMessage(socket, raw.toString()));
      socket.on("close", () => this.clients.delete(socket));
      socket.on("error", () => this.clients.delete(socket));
    });
  }

  private send(socket: WebSocket, msg: CareServerMessage): void {
    try {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
    } catch (err) {
      console.warn("[care-ws] send failed:", (err as Error).message);
    }
  }

  broadcast(msg: CareServerMessage): void {
    for (const s of this.clients.keys()) this.send(s, msg);
  }

  private async onMessage(socket: WebSocket, raw: string): Promise<void> {
    let msg: CareClientMessage;
    try {
      msg = JSON.parse(raw) as CareClientMessage;
    } catch {
      this.send(socket, { type: "care_error", message: "Invalid JSON" });
      return;
    }
    try {
      switch (msg.type) {
        case "hello":
          if (["patient", "doctor", "watch"].includes(msg.role)) this.clients.set(socket, msg.role);
          this.send(socket, { type: "care_session", session: checkinSession.get() });
          break;
        case "start_checkin":
          checkinAgent.open(this.clients.get(socket) === "watch" ? "watch" : "web");
          break;
        case "patient_text":
          if (msg.text?.trim()) await checkinAgent.handle(msg.text, { language: msg.language, source: msg.source ?? "voice" });
          break;
        case "patient_audio": {
          // Watch audio (16 kHz WAV) → Wispr Flow, with the live form as context
          const t = await transcribe(msg.audio_base64, checkinWisprContext("spoken to the watch"));
          if (!t.text) {
            this.send(socket, { type: "care_error", message: "Didn't catch that — please try again." });
            break;
          }
          await checkinAgent.handle(t.text, { language: t.detected_language ?? undefined, source: "watch" });
          break;
        }
        case "set_field":
          checkinSession.setFields([{ id: msg.id, value: msg.value }], "tap");
          break;
        case "watch_vitals":
          checkinSession.setVitals({ heart_rate: msg.resting_hr ?? null, spo2: msg.spo2 ?? null, steps: msg.steps ?? null });
          break;
        case "finish_checkin":
          checkinAgent.submitFromTap();
          break;
        case "cancel_checkin":
          checkinSession.cancel();
          break;
        default:
          this.send(socket, { type: "care_error", message: "Unknown message type" });
      }
    } catch (err) {
      const e = err as Error & { code?: string };
      if (!(err instanceof WisprNotConfigured)) console.error("[care-ws]", e.message);
      this.send(socket, { type: "care_error", message: e.message, code: e.code });
    }
  }
}

export const careWsHub = new CareWsHub();
