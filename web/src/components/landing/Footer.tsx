import Link from "next/link";
import { PoweredByWispr, WisprMark } from "@/components/brand/WisprFlow";
import { Reveal } from "@/components/Reveal";
import { BrandMark } from "./BrandMark";

export function Footer() {
  return (
    <footer className="relative overflow-hidden border-t border-line bg-paper-deep px-5 pt-24 pb-10 md:px-10">
      <div className="mx-auto max-w-6xl">
        <Reveal>
          <div className="text-center">
            <span className="eyebrow text-alert">Ready when you are</span>
            <p className="display mx-auto mt-5 max-w-[22ch] text-[clamp(2rem,5vw,3.6rem)] text-ink">
              Press the mic. Say it the way she would.
            </p>
            <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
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
              <Link href="/doctor" className="btn btn-ghost">
                See the dashboard
              </Link>
              <Link href="/explore" className="btn btn-ghost">
                Walk the 3D village
              </Link>
            </div>
            <div className="mt-8 flex justify-center">
              <PoweredByWispr />
            </div>
          </div>
        </Reveal>

        <div className="mt-20 flex flex-col items-center justify-between gap-6 border-t border-line pt-8 sm:flex-row">
          <BrandMark />
          <div className="eyebrow-sm flex flex-wrap items-center gap-5 text-ink-faint">
            <span className="inline-flex items-center gap-1.5">
              Speech: <WisprMark size={14} /> Wispr Flow
            </span>
            <span>AI: Gemini or Claude</span>
            <span>Calls: Twilio</span>
            <span>Wear OS fall detection</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
