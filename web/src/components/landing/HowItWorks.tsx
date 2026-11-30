import { Reveal } from "@/components/Reveal";

const STEPS = [
  {
    n: "01",
    title: "She speaks, in her own words",
    body: "“Le li, par uthte hi chakkar aaya.” Hindi, English or both in one sentence — into the watch, the tablet mic, or any text box through the Wispr Flow app. No app to learn, nothing to type.",
    tag: "Wispr Flow speech-to-text",
  },
  {
    n: "02",
    title: "Wispr gets the context",
    body: "Each recording goes to Wispr Flow with what's on screen, the field in focus, the last few turns, and her medicine and family names — so “Amlodipine” and “Priya” come back spelled right.",
    tag: "content_text · dictionary · conversation",
  },
  {
    n: "03",
    title: "The agent works the website",
    body: "One sentence fills several fields of the daily check-in, opens the right page, presses the right button. You see every field it touches light up. Nothing is filled that she didn't say.",
    tag: "Voice agent · Gemini or Claude",
  },
  {
    n: "04",
    title: "Code decides the risk",
    body: "Missed doses, dizziness three days running, sugar over 300, chest pain — fixed rules, not the model, decide green, amber or red. Amber goes to her doctor and son; red calls the family.",
    tag: "Deterministic rules",
    accent: true,
  },
  {
    n: "05",
    title: "Falls: ask her first",
    body: "The watch or phone feels a fall and Suraksha asks out loud. “Main theek hoon” closes it. Silence for a minute, the Help button, or “gir gayi” calls family one by one until someone says they're going.",
    tag: "Fall detection · escalation",
  },
  {
    n: "06",
    title: "Real calls, honest labels",
    body: "Twilio rings Rahul with “press 1 if you're going”. No answer moves to Priya. Without Twilio keys every call is shown as simulated — never faked as sent.",
    tag: "Twilio voice · WhatsApp · SMS",
  },
];

export function HowItWorks() {
  return (
    <section
      id="how"
      className="relative border-t border-line bg-paper-deep px-[clamp(20px,5vw,64px)] py-[clamp(64px,10vh,120px)]"
    >
      <div className="mx-auto max-w-[1180px]">
        <Reveal>
          <p className="eyebrow m-0 text-ink-faint">How it works</p>
          <h2 className="display mt-3 max-w-[22ch] text-[clamp(1.8rem,3.2vw,2.6rem)] text-ink">
            Say it. Wispr hears it. The agent does it.
          </h2>
        </Reveal>

        <ol className="mt-12 m-0 grid list-none gap-6 p-0 md:grid-cols-2 lg:grid-cols-3">
          {STEPS.map((step, i) => (
            <Reveal key={step.n} delay={0.06 * i}>
              <li
                className={
                  step.accent
                    ? "panel flex h-full flex-col gap-3 border-alert/20 bg-alert-wash p-6"
                    : "panel flex h-full flex-col gap-3 p-6"
                }
              >
                <span className="eyebrow text-ink-faint">{step.n}</span>
                <h3 className="m-0 text-[1.15rem] font-semibold text-ink">
                  {step.title}
                </h3>
                <p className="m-0 flex-1 text-[0.92rem] leading-relaxed text-ink-soft">
                  {step.body}
                </p>
                <span className="eyebrow-sm text-ink-faint">{step.tag}</span>
              </li>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}
