/** In-world interaction points (XZ). Tight radii — only fire at the door. */
export type HotspotId = "portal" | "docs" | "team";

export interface Hotspot {
  id: HotspotId;
  /** World-space XZ */
  pos: [number, number];
  radius: number;
}

export const HOTSPOTS: Hotspot[] = [
  // Teal stone portal — visit main website
  { id: "portal", pos: [-4.0, -2.8], radius: 1.15 },

  // Inside the gallery, by the bookshelf. The two zones at the gatehouse arch
  // (-7.86,-12.12 and -7.4,-11.5) were removed on request: they opened the
  // very same Documentation modal you get at the shelf, so you read the stack
  // on the doorstep and had no reason to walk in. The gate keeps its board and
  // its quest beacon; the modal now waits inside.
  { id: "docs", pos: [-11.2, -8.6], radius: 1.55 },
  { id: "docs", pos: [-10.4, -9.4], radius: 1.35 },

  // Tudor / rulebook house door — Incridea location id 1
  { id: "team", pos: [-1.0, -1.0], radius: 1.25 },
];

/** Prefer docs over team when zones overlap (museum path never shows Teammates). */
export function hotspotAt(x: number, z: number): Hotspot | null {
  const hits: { h: Hotspot; d: number }[] = [];
  for (const h of HOTSPOTS) {
    const d = Math.hypot(x - h.pos[0], z - h.pos[1]);
    if (d <= h.radius) hits.push({ h, d });
  }
  if (hits.length === 0) return null;

  const docs = hits.filter((x) => x.h.id === "docs");
  if (docs.length > 0) {
    docs.sort((a, b) => a.d - b.d);
    return docs[0]!.h;
  }

  hits.sort((a, b) => a.d - b.d);
  return hits[0]!.h;
}

/** The team behind Suraksha, shown at the Tudor cottage door. */
export const TEAM_NAME = "StarBugs";

/**
 * Names only — no role lines. Credit here is shared, not carved up.
 *
 * `crest` picks the heraldic beast drawn on the avatar (see `Crest.tsx`).
 * Initials in a coloured disc read as an org chart; this modal is parchment.
 */
export const TEAM = [
  { name: "Harshendra", crest: "stag", color: "#4f6b4e" },
  { name: "Naomi", crest: "owl", color: "#44566b" },
  { name: "Shashwath", crest: "fox", color: "#6b5344" },
] as const;

/**
 * What Suraksha runs on, shown in the Documentation panel and on the tome.
 *
 * `icon` is a file in `public/world/icons`. The Wispr Flow mark is Wispr's own;
 * the rest are plain line icons, because the other pieces are code in this repo
 * rather than products with a mark.
 */
export const STACK = [
  {
    id: "wispr",
    service: "Wispr Flow",
    icon: "wispr.svg",
    title: "Hear her words",
    body: "Hindi, English or both in one sentence becomes text, with her medicines and family names as context. The mic, the dictation bar, the watch and phone calls all go through it.",
  },
  {
    id: "agent",
    service: "Voice agent",
    icon: "agent.svg",
    title: "Understand, then act",
    body: "Gemini or Claude turns one sentence into form fields, page clicks and calls. Code checks every action against the page before it runs.",
  },
  {
    id: "checkin",
    service: "Daily check-in",
    icon: "form.svg",
    title: "Fill the form for her",
    body: "Doses, dizziness, sugar and BP fill in live as she talks. A question she skipped stays blank: nothing defaults to \u201ctaken\u201d.",
  },
  {
    id: "rules",
    service: "Risk rules",
    icon: "rules.svg",
    title: "Code decides",
    body: "Missed doses, red-flag symptoms and readings are scored in code, never by the model. Amber messages the doctor; red calls the family.",
  },
  {
    id: "watch",
    service: "Wear OS + phone",
    icon: "watch.svg",
    title: "Feel the fall",
    body: "Free-fall, impact, then stillness on the watch or the phone's motion sensor opens an SOS that asks her first.",
  },
  {
    id: "calls",
    service: "Twilio calls",
    icon: "phone.svg",
    title: "Call and listen",
    body: "A real call tells Rahul what happened. He can press 1 or just say \u201chaan, aa raha hoon\u201d, and Wispr Flow hears it.",
  },
  {
    id: "chain",
    service: "Escalation chain",
    icon: "people.svg",
    title: "Find someone",
    body: "Rahul, then Priya, then Sunita aunty, one at a time. A hop only ends when a person says they are coming.",
  },
  {
    id: "speech",
    service: "Spoken replies",
    icon: "speaker.svg",
    title: "Speak back",
    body: "Every reply is read aloud in her language, by the browser or the watch, so she never has to read a screen.",
  },
] as const;
