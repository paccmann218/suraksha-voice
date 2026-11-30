"use client";

import { useCallback, useRef, useState } from "react";
import { IDLE_SESSION, type ClientMessage, type ClientRole, type ConversationTurn, type ServerMessage, type SessionEvent } from "@/lib/types";
import { useSocket } from "./useSocket";

/** Live SOS session over /ws. `onAiTurn` fires for each new assistant line (the page speaks it). */
export function useSosSocket(role: ClientRole, onAiTurn?: (turn: ConversationTurn, session: SessionEvent) => void) {
  const [session, setSession] = useState<SessionEvent>(IDLE_SESSION);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const latest = useRef<SessionEvent>(IDLE_SESSION);

  const onMessage = useCallback(
    (msg: ServerMessage) => {
      if (msg.type === "session") {
        latest.current = msg.session;
        setSession(msg.session);
      } else if (msg.type === "transcript_delta") {
        setSession((prev) => {
          if (prev.session_id && prev.session_id !== msg.session_id) return prev;
          if (prev.transcript.some((t) => t.timestamp === msg.turn.timestamp && t.text === msg.turn.text)) return prev;
          return { ...prev, transcript: [...prev.transcript, msg.turn] };
        });
        if (msg.turn.speaker === "ai") onAiTurn?.(msg.turn, latest.current);
      } else if (msg.type === "error") {
        setError({ message: msg.message, code: msg.code });
      }
    },
    [onAiTurn]
  );

  const { connected, send } = useSocket<ServerMessage, ClientMessage>("/ws", { type: "hello", role }, onMessage);
  return { session, connected, error, clearError: () => setError(null), send };
}
