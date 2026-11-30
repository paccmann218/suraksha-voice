"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { PoweredByWispr } from "@/components/brand/WisprFlow";
import { HeroCall } from "./HeroCall";

const rise = (delay: number) => ({
  initial: { opacity: 0, y: 18 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.85, delay, ease: [0.22, 1, 0.36, 1] as const },
});

export function Hero() {
  return (
    <section className="hero-stage relative flex min-h-[100svh] flex-col justify-center overflow-hidden">
      <div className="pointer-events-none absolute inset-0 -z-10">
        <div className="hero-grid absolute inset-0" />
        <div
          className="absolute -top-32 right-[-8%] h-[560px] w-[560px] rounded-full blur-3xl"
          style={{
            background:
              "radial-gradient(circle, oklch(0.56 0.18 28 / 0.09), transparent 70%)",
          }}
        />
        <div
          className="absolute bottom-[-10%] left-[-12%] h-[480px] w-[480px] rounded-full blur-3xl"
          style={{
            background:
              "radial-gradient(circle, oklch(0.72 0.08 85 / 0.22), transparent 70%)",
          }}
        />
      </div>

      <div className="hero-inner mx-auto w-full max-w-[1180px] px-[clamp(20px,5vw,64px)] pt-[clamp(80px,11vh,104px)] pb-[clamp(32px,6vh,56px)]">
        <div className="hero-copy">
          <motion.p className="hero-eyebrow" {...rise(0.04)}>
            India Runs on Voice · Healthcare
          </motion.p>

          <motion.h1 className="hero-title" {...rise(0.1)}>
            <span className="hero-kicker">Suraksha</span>
            <span className="hero-impact">
              She speaks.
              <br />
              <em>The form fills itself.</em>
            </span>
          </motion.h1>

          <motion.p className="hero-lede" {...rise(0.18)}>
            Elders living alone are asked to fill health forms, log doses, tap
            through apps and dial phones. Suraksha is a voice agent that does it for
            her: she answers in Hindi, English or both, Wispr Flow turns it into text,
            and the agent fills her daily check-in, calls her son, and gets help when
            she falls — on the website, live, while she talks.
          </motion.p>

          <motion.div className="hero-ctas" {...rise(0.22)}>
            <Link href="/checkin" className="btn btn-primary">
              Try the voice check-in
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3"
                />
              </svg>
            </Link>
            <Link href="/sos" className="btn btn-ghost">
              Fall &amp; SOS
            </Link>
          </motion.div>

          <motion.div className="hero-tags items-center" {...rise(0.26)}>
            <PoweredByWispr />
            {["Hindi · English · Hinglish", "Twilio calls", "Wear OS"].map((t) => (
              <span key={t} className="hero-tag">{t}</span>
            ))}
          </motion.div>

          <motion.p className="mt-4 text-[0.92rem] text-ink-soft" {...rise(0.3)}>
            Or{" "}
            <Link href="/explore" className="font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">
              walk through her story in the 3D village
            </Link>{" "}
            — the fall, the call, and the people who come.
          </motion.p>

          <motion.dl className="hero-stats" {...rise(0.34)}>
            {[
              { n: "0", l: "Forms typed" },
              { n: "1", l: "Sentence, many fields" },
              { n: "60s", l: "Silence after a fall → family" },
            ].map((s) => (
              <div key={s.l} className="hero-stat">
                <dt className="display">{s.n}</dt>
                <dd>{s.l}</dd>
              </div>
            ))}
          </motion.dl>
        </div>

        <motion.div className="product-seal" {...rise(0.2)}>
          <HeroCall />
        </motion.div>
      </div>

      <button
        type="button"
        className="scroll-hint"
        onClick={() =>
          window.scrollTo({ top: window.innerHeight * 0.92, behavior: "smooth" })
        }
      >
        <span className="eyebrow-sm">Scroll the story</span>
        <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
        </svg>
      </button>
    </section>
  );
}
