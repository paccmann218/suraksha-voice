import { type EscalationHop, ROLE_LABEL } from "@/lib/types";
import { cn, formatClock } from "@/lib/utils";

const STATUS_STYLE: Record<EscalationHop["status"], { chip: string; dot: string; label: string }> = {
  pending: { chip: "", dot: "bg-ink-faint", label: "Waiting" },
  notified: { chip: "chip-warn", dot: "bg-warn", label: "Being asked" },
  acknowledged: { chip: "chip-ok", dot: "bg-ok", label: "On the way" },
  timed_out: { chip: "chip-alert", dot: "bg-alert", label: "No answer" },
  skipped: { chip: "", dot: "bg-ink-faint", label: "Skipped" },
  failed: { chip: "chip-alert", dot: "bg-alert", label: "Couldn't reach" },
};

const CHANNEL: Record<NonNullable<EscalationHop["channel"]>, string> = {
  voice: "Phone call",
  sms: "SMS",
  whatsapp: "WhatsApp",
  simulated: "Simulated (no Twilio)",
};

export function EscalationProgress({ chain }: { chain: EscalationHop[] }) {
  return (
    <section className="panel p-6">
      <h2 className="eyebrow m-0 mb-4 text-ink-faint">Who is being asked</h2>
      {chain.length === 0 ? (
        <p className="m-0 text-sm text-ink-faint">Family are called one at a time once Suraksha decides she needs someone.</p>
      ) : (
        <ol className="m-0 grid list-none gap-2 p-0">
          {chain.map((hop, i) => {
            const style = STATUS_STYLE[hop.status];
            return (
              <li key={`${hop.contact_id}-${i}`} className="panel-sunk flex items-start justify-between gap-3 px-3.5 py-3">
                <div className="min-w-0">
                  <div className="eyebrow-sm text-ink-faint">
                    {i + 1}. {ROLE_LABEL[hop.contact_role]} · {hop.relation}
                  </div>
                  <div className="mt-1 truncate text-[0.95rem] font-medium text-ink">{hop.contact_name}</div>
                  <div className="mt-1 text-[0.74rem] text-ink-faint">
                    {hop.channel ? CHANNEL[hop.channel] : hop.simulated ? "Simulated (no Twilio)" : hop.phone ? hop.phone : "No phone saved"}
                    {hop.notified_at ? ` · ${formatClock(hop.notified_at)}` : ""}
                    {hop.note ? ` · ${hop.note}` : ""}
                  </div>
                </div>
                <span className={cn("chip shrink-0", style.chip)}>
                  <span className={cn("h-1.5 w-1.5 rounded-full", style.dot, hop.status === "notified" && "animate-pulse")} />
                  {style.label}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
