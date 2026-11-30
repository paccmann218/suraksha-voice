/* eslint-disable @next/next/no-img-element -- static SVGs, nothing to optimise */
import { cn } from "@/lib/utils";

/**
 * Wispr Flow's own marks, served from public/brand exactly as wisprflow.ai
 * publishes them. Used as attribution: every spoken word in Suraksha is
 * transcribed by Wispr Flow.
 */
const WISPR_URL = "https://wisprflow.ai";

/** The round Wispr mark, sized like an icon. */
export function WisprMark({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <img
      src="/brand/wispr-flow-mark.svg"
      width={size}
      height={size}
      alt=""
      aria-hidden
      className={cn("inline-block shrink-0", className)}
    />
  );
}

/** "Voice by Wispr Flow" pill with the official wordmark. Links to wisprflow.ai. */
export function PoweredByWispr({ label = "Voice by", className }: { label?: string; className?: string }) {
  return (
    <a
      href={WISPR_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={cn("wispr-badge", className)}
      aria-label={`${label} Wispr Flow`}
      title="Every spoken word is transcribed by Wispr Flow"
    >
      <WisprMark size={18} />
      <span className="wispr-badge-label">{label}</span>
      <img src="/brand/wispr-flow-wordmark.svg" alt="" aria-hidden width={50} height={14} className="wispr-badge-wordmark" />
    </a>
  );
}
