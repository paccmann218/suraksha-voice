"use client";

import Link from "next/link";
import { useMemo } from "react";
import { StateBadge } from "@/components/Badges";
import { EscalationProgress } from "@/components/command/EscalationProgress";
import { LiveTranscript } from "@/components/command/LiveTranscript";
import { HandoffCard, PatientStatus } from "@/components/command/PatientPanels";
import { Timeline } from "@/components/command/Timeline";
import { AppNav } from "@/components/ui/AppNav";
import { AppShell, Banner, EmptyState } from "@/components/ui/Shell";
import { Check } from "@/components/ui/Icon";
import { useAgentSurface } from "@/components/voice/VoiceProvider";
import { useSosSocket } from "@/hooks/useSosSocket";
import { isActive } from "@/lib/types";

/** The family's live view of an alert: transcript, who is being called, the handoff note. */
export default function CommandPage() {
  const { session, connected, error, send } = useSosSocket("dashboard");
  const active = isActive(session);
  const someoneComing = session.escalation_chain.find((h) => h.status === "acknowledged");

  useAgentSurface(
    useMemo(
      () => ({
        title: "Live alert view for family",
        summary: active
          ? `Alert open, state ${session.state}. ${session.handoff ? `Condition: ${session.handoff.condition}.` : ""} ${session.escalation_chain.map((h) => `${h.contact_name}: ${h.status}`).join(", ")}`
          : "No alert open right now.",
        actions: [
          { id: "confirm_arrival", label: "Someone has reached her (close the alert)" },
          { id: "reset_alert", label: "Reset the alert view" },
        ],
        onClick: (id: string) => {
          if (id === "confirm_arrival") send({ type: "confirm_arrival" });
          if (id === "reset_alert") send({ type: "reset" });
        },
      }),
      [active, session.state, session.handoff, session.escalation_chain, send]
    )
  );

  return (
    <AppShell>
      <AppNav live={connected} right={<StateBadge state={session.state} live />} />
      {error && <Banner tone="alert">{error.message}</Banner>}

      {session.state === "idle" ? (
        <EmptyState icon={<Check size={28} />}>
          <span className="text-ink-soft">No alert right now. Boring is good.</span>
          <span>
            Try it: open <Link href="/sos" className="text-alert">SOS</Link> and press Help, simulate a fall, or say “main gir gayi”.
          </span>
        </EmptyState>
      ) : (
        <>
          {someoneComing && active && (
            <Banner tone="ok">
              <strong>{someoneComing.contact_name}</strong>&nbsp;is on the way. Suraksha keeps talking to her until they arrive.
            </Banner>
          )}
          <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
            <div className="flex min-h-[460px] flex-col">
              <LiveTranscript turns={session.transcript} active={active} />
            </div>
            <div className="flex flex-col gap-4">
              <PatientStatus session={session} />
              <HandoffCard handoff={session.handoff} />
            </div>
          </div>
          <EscalationProgress chain={session.escalation_chain} />
          <Timeline entries={session.timeline} />
          <div className="flex flex-wrap gap-2">
            {active && (
              <button type="button" data-agent-id="confirm_arrival" className="btn btn-ok" onClick={() => send({ type: "confirm_arrival" })}>
                Someone has reached her
              </button>
            )}
            {session.session_id && (
              <Link href={`/family?s=${session.session_id}`} className="btn btn-ghost no-underline">
                Family phone view
              </Link>
            )}
            <button type="button" data-agent-id="reset_alert" className="btn btn-ghost" onClick={() => send({ type: "reset" })}>
              Reset
            </button>
          </div>
        </>
      )}
    </AppShell>
  );
}
