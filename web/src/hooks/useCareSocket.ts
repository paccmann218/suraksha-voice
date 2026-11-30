"use client";

import { useCallback, useRef, useState } from "react";
import type { CareClientMessage, CareServerMessage, CareTurn, CheckinSession, DoctorView } from "@/lib/careTypes";
import { useSocket } from "./useSocket";

/** Live check-in form + doctor dashboard over /care. */
/** `onAgentTurn` gets the session as it stood when the line was spoken (so callers know if the form is still open). */
export function useCareSocket(role: "patient" | "doctor", onAgentTurn?: (turn: CareTurn, session: CheckinSession | null) => void) {
  const [session, setSession] = useState<CheckinSession | null>(null);
  const [doctor, setDoctor] = useState<DoctorView | null>(null);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const latest = useRef<CheckinSession | null>(null);

  const onMessage = useCallback(
    (msg: CareServerMessage) => {
      if (msg.type === "care_session") {
        latest.current = msg.session;
        setSession(msg.session);
      }
      else if (msg.type === "care_doctor") setDoctor(msg.view);
      else if (msg.type === "care_turn") {
        if (msg.turn.speaker === "agent") onAgentTurn?.(msg.turn, latest.current);
      } else if (msg.type === "care_error") setError({ message: msg.message, code: msg.code });
    },
    [onAgentTurn]
  );

  const { connected, send } = useSocket<CareServerMessage, CareClientMessage>("/care", { type: "hello", role }, onMessage);
  return { session, doctor, connected, error, clearError: () => setError(null), send };
}
