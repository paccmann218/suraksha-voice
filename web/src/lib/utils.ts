import type { SessionState, Severity } from "./types";

/**
 * The route without a trailing slash. The static export (Amplify) serves
 * `/checkin/`, the Node server serves `/checkin`; everything compares the bare form.
 */
export function cleanPath(path: string | null | undefined): string {
  if (!path) return "/";
  return path.length > 1 ? path.replace(/\/+$/, "") || "/" : path;
}

export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function formatClock(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "";
  }
}

/** Timeline labels arrive human-readable; just tidy the first letter. */
export function prettyTimelineLabel(label: string): string {
  const t = label.replace(/_/g, " ").trim();
  return t ? t[0]!.toUpperCase() + t.slice(1) : t;
}

type Tone = {
  text: string;
  bg: string;
  ring: string;
  dot: string;
};

export const STATE_TONE: Record<SessionState, Tone> = {
  idle: {
    text: "text-ink-faint",
    bg: "bg-paper-sunk",
    ring: "ring-line",
    dot: "bg-ink-faint",
  },
  listening: {
    text: "text-ink",
    bg: "bg-paper-deep",
    ring: "ring-line",
    dot: "bg-ok",
  },
  triaging: {
    text: "text-ink",
    bg: "bg-paper-deep",
    ring: "ring-line",
    dot: "bg-ok",
  },
  reassuring: {
    text: "text-ok",
    bg: "bg-ok-wash",
    ring: "ring-ok/25",
    dot: "bg-ok",
  },
  handoff_generated: {
    text: "text-warn",
    bg: "bg-warn-wash",
    ring: "ring-warn/30",
    dot: "bg-warn",
  },
  escalating: {
    text: "text-alert",
    bg: "bg-alert-wash",
    ring: "ring-alert/25",
    dot: "bg-alert",
  },
  awaiting_handover: {
    text: "text-alert",
    bg: "bg-alert-wash",
    ring: "ring-alert/30",
    dot: "bg-alert",
  },
  resolved: {
    text: "text-ok",
    bg: "bg-ok-wash",
    ring: "ring-ok/25",
    dot: "bg-ok",
  },
};

export const SEVERITY_TONE: Record<Severity, Tone> = {
  low: {
    text: "text-ok",
    bg: "bg-ok-wash",
    ring: "ring-ok/25",
    dot: "bg-ok",
  },
  medium: {
    text: "text-warn",
    bg: "bg-warn-wash",
    ring: "ring-warn/30",
    dot: "bg-warn",
  },
  high: {
    text: "text-alert",
    bg: "bg-alert-wash",
    ring: "ring-alert/30",
    dot: "bg-alert",
  },
};

export const UNKNOWN_TONE: Tone = {
  text: "text-ink-faint",
  bg: "bg-paper-sunk",
  ring: "ring-line",
  dot: "bg-ink-faint",
};
