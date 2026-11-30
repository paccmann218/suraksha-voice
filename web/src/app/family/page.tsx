"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { SeverityBadge } from "@/components/Badges";
import { AppShell, Banner } from "@/components/ui/Shell";
import { useAgentSurface } from "@/components/voice/VoiceProvider";
import { useSosSocket } from "@/hooks/useSosSocket";
import { isActive, STATE_LABEL } from "@/lib/types";

/** Where the WhatsApp/SMS link lands: one family member, one decision. */
function FamilyView() {
  const params = useSearchParams();
  // Link from the WhatsApp/SMS alert: /family?s=<alert id>&c=<contact id>. Without ?s it shows the current alert.
  const sessionId = params.get("s");
  const contactId = params.get("c") ?? undefined;
  const { session, connected, error, send } = useSosSocket("family");
  const sameAlert = !sessionId || session.session_id === sessionId;
  const active = sameAlert && isActive(session);
  const me = session.escalation_chain.find((h) => h.contact_id === contactId);
  const coming = session.escalation_chain.find((h) => h.status === "acknowledged");
  const iAmComing = Boolean(coming && (!contactId || coming.contact_id === contactId));

  const onMyWay = () => {
    navigator.vibrate?.(200);
    send({ type: "family_on_my_way", contact_id: contactId });
  };
  const arrived = () => {
    navigator.vibrate?.([100, 60, 100]);
    send({ type: "family_arrived" });
  };

  useAgentSurface(
    useMemo(
      () => ({
        title: "Family response page",
        summary: active ? `Alert for ${session.handoff?.patient_name ?? "her"}: ${session.handoff?.condition ?? ""}` : "This alert is closed.",
        actions: active ? [{ id: "on_my_way", label: "I'm on my way" }, { id: "arrived", label: "I've arrived" }] : [],
        onClick: (id: string) => (id === "on_my_way" ? onMyWay() : id === "arrived" ? arrived() : undefined),
      }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [active, session.handoff, contactId]
    )
  );

  if (!connected && !session.session_id) return <p className="text-ink-faint">Connecting…</p>;

  if (!sameAlert || session.state === "idle") {
    return <Banner tone="calm">This alert has ended or was replaced by a newer one.</Banner>;
  }

  const h = session.handoff;
  return (
    <div className="flex flex-col gap-5">
      {error && <Banner tone="alert">{error.message}</Banner>}
      <section className={active ? "panel border-alert/40 p-6" : "panel border-ok/40 p-6"}>
        <p className={active ? "eyebrow m-0 text-alert" : "eyebrow m-0 text-ok"}>{active ? "Active alert" : "Resolved"}</p>
        <h1 className="display m-0 mt-2 text-[2rem] text-ink">{h?.patient_name ?? "Your parent"}</h1>
        <p className="m-0 mt-1 text-ink-soft">{STATE_LABEL[session.state]} · Suraksha is talking to her</p>
        {h && (
          <div className="mt-4 flex flex-col gap-2">
            <SeverityBadge severity={h.severity} />
            <p className="m-0 text-[1.1rem] font-semibold text-ink">{h.condition}</p>
            <p className="m-0 text-ink-soft">{h.symptoms.join(" · ")}</p>
            <p className="m-0 text-[0.9rem] text-ink-faint">{h.location}</p>
          </div>
        )}
      </section>

      {active && (
        <>
          {!iAmComing ? (
            <button type="button" data-agent-id="on_my_way" className="btn btn-alert btn-lg btn-block" onClick={onMyWay}>
              I&apos;m on my way
            </button>
          ) : (
            <>
              <Banner tone="ok">She has been told {coming?.contact_name ?? "you"} {coming ? "is" : "are"} coming.</Banner>
              <button type="button" data-agent-id="arrived" className="btn btn-ok btn-lg btn-block" onClick={arrived}>
                I&apos;ve arrived
              </button>
            </>
          )}
          {me && <p className="m-0 text-center text-[0.85rem] text-ink-faint">You are {me.contact_name} · {me.status.replace("_", " ")}</p>}
          <a href="tel:112" className="btn btn-ghost btn-block no-underline">
            Call 112 (emergency)
          </a>
        </>
      )}

      {h && (
        <section className="panel p-5 text-[0.92rem]">
          <h2 className="eyebrow m-0 mb-2 text-ink-faint">Before you go in</h2>
          <p className="m-0 text-ink-soft">History: {h.medical_history.join(", ") || "—"}</p>
          <p className="m-0 mt-1 text-ink-soft">Medicines: {h.medications.join(", ") || "—"}</p>
          <p className="m-0 mt-1 text-ink">{h.recommended_action}</p>
        </section>
      )}
    </div>
  );
}

export default function FamilyPage() {
  return (
    <AppShell width="phone">
      <Suspense fallback={null}>
        <FamilyView />
      </Suspense>
    </AppShell>
  );
}
