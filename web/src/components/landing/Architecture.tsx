import { Reveal } from "@/components/Reveal";

const PHASES = [
  { id: "speak", label: "She speaks", tone: "calm" },
  { id: "wispr", label: "Wispr Flow", tone: "ok" },
  { id: "agent", label: "Agent acts", tone: "warn" },
  { id: "rules", label: "Rules decide", tone: "warn" },
  { id: "family", label: "Family, if needed", tone: "ok" },
] as const;

const TONE_CLS = {
  calm: "bg-paper-deep text-ink ring-line",
  warn: "bg-warn-wash text-warn ring-warn/30",
  alert: "bg-alert-wash text-alert ring-alert/25",
  ok: "bg-ok-wash text-ok ring-ok/25",
} as const;

const LAYERS = [
  {
    name: "Wispr Flow",
    detail: "REST + streaming client tokens · page context · dictionary",
    role: "Every word she says becomes text",
  },
  {
    name: "Voice agent",
    detail: "Gemini or Claude · actions validated against the page",
    role: "Fills forms, opens pages, presses buttons",
  },
  {
    name: "Check-in form",
    detail: "Built from her conditions and medicines",
    role: "Doses, symptoms, readings, sleep, meals",
  },
  {
    name: "Risk rules",
    detail: "Plain code, unit-tested",
    role: "Green · amber · red",
  },
  {
    name: "Fall & SOS",
    detail: "Wear OS / phone accelerometer · asks her first",
    role: "Silence or distress → escalation",
  },
  {
    name: "Calls",
    detail: "Twilio voice · press 1 · WhatsApp / SMS",
    role: "Rahul → Priya → Sunita aunty",
  },
];

export function Architecture() {
  return (
    <section id="stack" className="relative px-[clamp(20px,5vw,64px)] py-[clamp(80px,14vh,128px)]">
      <div className="mx-auto max-w-6xl">
        <div className="grid gap-16 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20">
          <div>
            <Reveal>
              <span className="eyebrow text-alert">The spine</span>
              <h2 className="display mt-5 text-[clamp(1.85rem,3.8vw,2.85rem)] text-ink">
                Voice in. Actions out. Rules in between.
              </h2>
              <p className="mt-6 max-w-[42ch] text-[1rem] font-normal leading-[1.6] text-ink-soft">
                Wispr Flow turns her speech into text. The agent proposes actions; code checks
                each one against the page before the browser runs it. Risk and escalation are
                decided by rules, not by the model. Every page also works without any API key —
                it just tells you which key is missing.
              </p>
            </Reveal>

            <Reveal delay={0.12}>
              <div className="mt-10 flex flex-wrap items-center gap-2">
                {PHASES.map((s, i) => (
                  <span key={s.id} className="flex items-center gap-2">
                    <span
                      className={`eyebrow-sm rounded-full px-3 py-1.5 ring-1 ${TONE_CLS[s.tone]}`}
                    >
                      {s.label}
                    </span>
                    {i < PHASES.length - 1 && (
                      <span className="text-line-strong">→</span>
                    )}
                  </span>
                ))}
              </div>
            </Reveal>
          </div>

          <Reveal delay={0.08}>
            <ul className="m-0 grid list-none gap-px overflow-hidden rounded-[20px] border border-line bg-line p-0">
              {LAYERS.map((l) => (
                <li
                  key={l.name}
                  className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 bg-card px-7 py-5"
                >
                  <div>
                    <div className="text-[1rem] font-semibold text-ink">
                      {l.name}
                    </div>
                    <div className="eyebrow-sm mt-1.5 text-ink-faint">
                      {l.detail}
                    </div>
                  </div>
                  <div className="text-[0.875rem] text-ink-soft">{l.role}</div>
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
