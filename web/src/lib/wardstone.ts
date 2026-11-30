/**
 * The wardstone: the in-world name for Suraksha's watch.
 *
 * Everything below mirrors the real pipeline in `backend/src/sos` and
 * `backend/src/services/escalation.ts`. Nothing here invents a capability the
 * product does not have. Only the clock is compressed, and the overlay says so.
 *
 * Real timings, for reference:
 *   FALL_NO_RESPONSE_MS = 60000        seconds she has to answer after a fall
 *   ESCALATION_ACK_TIMEOUT_MS = 45000  per family contact on a live call
 */

/** One row in the overlay's "what is actually happening" rail. */
export interface RailStep {
  id: string;
  /** File under /public/world/icons. */
  icon?: string;
  /** Badge over the row. Omitted when the step is plain code. */
  service?: string;
  /** The real call this step maps to. */
  call: string;
  /** Said plainly, for someone who does not read code. */
  note: string;
  /** Where to look in the repo. */
  source: string;
  /** Rendered dim: the real workflow has this step, this run never reached it. */
  skipped?: boolean;
}

/** Demo clock. Real windows are longer; the overlay labels the compression. */
export const TIMING = {
  /** Impact screen before Suraksha speaks. */
  impactMs: 1900,
  /** Stand-in for FALL_NO_RESPONSE_MS = 60 seconds. */
  answerMs: 12_000,
  /** Stand-in for ESCALATION_ACK_TIMEOUT_MS = 45 seconds. */
  stepMs: 2100,
  /** How long the character is on the ground and input-locked. */
  fallLockMs: 1600,
} as const;

export const HONESTY_NOTE =
  "Simulated in the browser · the real app waits 60 seconds for her answer, then 45 seconds per contact";

/** Beat 1: the watch feels it. */
export const IMPACT_STEP: RailStep = {
  id: "impact",
  icon: "watch.svg",
  service: "Wear OS · phone motion",
  call: '/ws → { type: "trigger", trigger_type: "fall_detected" }',
  note: "Free-fall, then impact, then stillness. The watch (or the phone on /sos) opens one SOS session.",
  source: "wear-os/…/FallDetector.kt · web/src/lib/fallDetector.ts",
};

/** Beat 2: it asks her first. This is the whole product. */
export const ASK_STEP: RailStep = {
  id: "ask",
  icon: "speaker.svg",
  service: "Spoken aloud",
  call: 'handleTrigger("fall_detected") → "asking her first"',
  note: "Nobody is phoned yet. She hears the question in Hindi and has 60 seconds to answer, by voice.",
  source: "backend/src/sos/orchestrator.ts · handleTrigger()",
};

/** The question Suraksha actually asks, from the orchestrator. */
export const ASK_COPY = {
  hi: "अम्मा जी, लगता है आप गिर गई हैं। क्या आप ठीक हैं?",
  en: "It looks like you may have fallen. Are you okay? Can you get up?",
} as const;

/**
 * Suraksha is the band on the wrist and the voice that speaks through it.
 * One name for both: the face wears it and the dialogue is its own.
 */
export const DEVICE_NAME = "SURAKSHA";

/** Roman numerals, so the sequence and the gallery walls count the same way. */
export const ROMAN = ["I", "II", "III", "IV", "V"] as const;

/**
 * What the wardstone says out loud, shown in the comic balloon above her.
 * Short lines: this is a speech bubble, not a paragraph.
 */
export const BUBBLE = {
  impact: { hi: "", en: "…that was a fall." },
  ask: { hi: ASK_COPY.hi, en: ASK_COPY.en },
  okay: { hi: "अच्छा लगा सुनकर।", en: "Glad you're okay. Nobody was called." },
  escalating: { hi: "", en: "No answer. I'm finding someone." },
  resolvedOkay: { hi: "", en: "Nobody was called." },
  resolvedHelp: { hi: "", en: "Priya is on her way." },
} as const;

export type BubbleKey = keyof typeof BUBBLE;

/** Branch A: she answers. Everything stops. */
export const OKAY_STEPS: RailStep[] = [
  {
    id: "heard",
    icon: "wispr.svg",
    service: "Wispr Flow",
    call: '"main theek hoon" → handlePatientText()',
    note: "Her spoken answer is transcribed by Wispr Flow, with the SOS as context.",
    source: "backend/src/voice/wispr.ts · transcribe()",
  },
  {
    id: "okay",
    call: 'soundsOkay(text) → state "resolved"',
    note: "The session closes where it stands. No one is phoned, and the no-response timer is cleared.",
    source: "backend/src/sos/orchestrator.ts · agent/safety.ts",
  },
];

/** Branch B: she cannot answer. Code decides, then people are found. */
export const ESCALATION_STEPS: RailStep[] = [
  {
    id: "silence",
    call: "startNoResponseTimer() fires",
    note: "No answer in time. She may be on the floor and unable to reach her wrist, so silence counts as high severity.",
    source: "backend/src/sos/orchestrator.ts",
  },
  {
    id: "chain",
    icon: "people.svg",
    service: "Escalation chain",
    call: "buildChain(contacts) → Rahul, Priya, Sunita aunty",
    note: "Family first by their order, then the neighbour. One person at a time.",
    source: "backend/src/services/escalation.ts · buildChain()",
  },
  {
    id: "rahul",
    icon: "phone.svg",
    service: "Twilio call",
    call: "callAlert(Rahul) · <Say> + <Gather> + <Record>",
    note: "Rahul's phone rings and a voice tells him what happened. His 45 seconds pass with no answer.",
    source: "backend/src/services/twilio.ts · alertTwiml()",
  },
  {
    id: "priya",
    icon: "wispr.svg",
    service: "Wispr Flow",
    call: '/voice/reply → "haan, aa rahi hoon" → acknowledge()',
    note: "Priya answers by speaking. Wispr Flow transcribes her reply, it is read as a yes, and the chain stops.",
    source: "backend/src/routes/twilio.ts · voice/phone.ts classifyFamilyReply()",
  },
  {
    id: "neighbour",
    skipped: true,
    call: "next hop → Sunita aunty",
    note: "Not reached this time. Had Priya not answered either, the neighbour next door would have been called.",
    source: "backend/src/services/escalation.ts",
  },
  {
    id: "resolved",
    icon: "speaker.svg",
    service: "Spoken aloud",
    call: '"Priya aapke paas aa rahi hain"',
    note: "Amma hears who is coming, built from the real chain state, not a canned line.",
    source: "backend/src/sos/orchestrator.ts · handleFamilyOnMyWay()",
  },
];

/* ------------------------------------------------------------------ *
 * Opening story. Shown every run by default so demos repeat; the opt-out
 * is local-only, like `stoneVisibility` (decision D1 — no network).
 * ------------------------------------------------------------------ */

const INTRO_KEY = "suraksha.intro.hidden";

export function introHidden(): boolean {
  try {
    return localStorage.getItem(INTRO_KEY) === "1";
  } catch {
    return false; // private mode / storage blocked: tell the story anyway
  }
}

export function setIntroHidden(hidden: boolean) {
  try {
    if (hidden) localStorage.setItem(INTRO_KEY, "1");
    else localStorage.removeItem(INTRO_KEY);
  } catch {
    /* nothing to do — the story just shows again next time */
  }
}

/* ------------------------------------------------------------------ *
 * Command bus.
 *
 * The Stumble pill lives in the DOM HUD; the character lives inside the
 * R3F tree. Module-level state is how this file's neighbours already
 * bridge that gap (see `playerPosition` in characterController.tsx).
 * ------------------------------------------------------------------ */

type FallListener = () => void;
const listeners = new Set<FallListener>();

/** Ask the character to take a fall. No-op until the controller is mounted. */
export function requestFall() {
  for (const fn of listeners) fn();
}

/** Returns an unsubscribe function. */
export function subscribeFall(fn: FallListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/**
 * Keeps her on the ground for as long as the panel is open. Getting up halfway
 * through would undercut the one beat that matters: she is down and not
 * answering. Read per-frame, so it is module state rather than React state.
 */
export const fallHold = { active: false };

export function setFallHold(active: boolean) {
  fallHold.active = active;
}

/* ------------------------------------------------------------------ *
 * Wrist glow — read every frame by the 3D wardstone on her forearm, so
 * the watch reacts before any DOM appears.
 * ------------------------------------------------------------------ */

export type WristMood = "calm" | "alert" | "resolved";
export const wrist = { mood: "calm" as WristMood };

export function setWristMood(mood: WristMood) {
  wrist.mood = mood;
}
