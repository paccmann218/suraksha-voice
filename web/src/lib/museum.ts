/**
 * What stands in the middle of the gallery, and what it says.
 *
 * Positions are derived, not typed. The gallery's boards span world
 * x -14.39..-9.18 and z -15.16..-9.59 (see `scripts/measure-gallery.mjs`), so
 * the room centre is the mid-range — not the board centroid, which skews left
 * because the east side is the open entrance. The stones sit on a ring around
 * it, skipping the arc the entrance occupies.
 *
 * Floor height is never written down here: everything raycasts onto the ground
 * at mount, the way `WorldSign` does.
 */

import * as THREE from "three";

import { BOARD_TOP_Y } from "@/lib/gallery";

/** Mid-range of the board extents, i.e. the middle of the room. */
export const ROOM_CENTRE: [number, number] = [-11.79, -12.38];

/**
 * Radius of the stone ring. Pulled in from 2.0: the room is only ~5.2 x 5.6,
 * so at 2.0 the stones stood within ~0.6 of the walls and read as overlapping
 * the wall itself.
 */
export const STONE_RING = 1.5;

export interface LoreStone {
  id: string;
  /**
   * Degrees around ROOM_CENTRE, measured as atan2(dz, dx).
   *
   * The five sweep 90 -> 270, an even arc through the west. The gallery is
   * walled on three sides and open on the east — that is the only side with no
   * board run, and it is where you come in and where the stairs are — so the
   * whole eastern half is deliberately left clear.
   */
  angle: number;
  at: [number, number];
  /** Carved on the plinth and shown as the modal's eyebrow. */
  kicker: string;
  title: string;
  /** Lead paragraph. */
  lead: string;
  /** Body lines. */
  points: string[];
  /** Optional closing line, set in the display face. */
  close?: string;
  /** Optional two-column figure table, used by the market stone. */
  figures?: { label: string; value: string; source: "published" | "assumption" | "price" }[];
}

export const LORE_STONES: LoreStone[] = [
  {
    id: "why",
    angle: 90,
    at: [-11.79, -10.88],
    kicker: "The first stone",
    title: "Why we built it",
    lead: "Every health tool asks an elder to type, tap or fill a form. Amma can do none of those comfortably. She can talk.",
    points: [
      "Her doctor sees her every few weeks and hears \u201csab theek hai\u201d. The dizzy Tuesday and the missed evening dose were never written down.",
      "Her son in Pune can phone, but he cannot see whether she took her tablets.",
      "Suraksha asks her once a day, in her language, and fills the form from what she says. When something is wrong, it calls the person who can actually come.",
    ],
    close: "She speaks. The form fills itself.",
  },
  {
    id: "who",
    angle: 135,
    at: [-12.85, -11.32],
    kicker: "The second stone",
    title: "Who it is for",
    lead: "One household, and the people around it.",
    points: [
      "Amma, Kamala Sharma, 72, Jayanagar, Bengaluru. High BP and type 2 diabetes, four doses a day. Speaks Hindi, mixes in English, and lives on her own.",
      "Rahul, her son, in Pune. A phone call is all he has.",
      "Priya, her daughter. Second in the chain.",
      "Sunita aunty, next door. The fastest help there is.",
      "Dr. Rao, who gets a report before her next visit instead of a blank page.",
    ],
    close: "The household is seeded demo data, and the app says so.",
  },
  {
    id: "market",
    angle: 180,
    at: [-13.29, -12.38],
    kicker: "The third stone",
    title: "How big this is",
    lead: "Published figures only. Where a number is ours, it says so.",
    figures: [
      { label: "Indians aged 60+ (2022)", value: "149 million", source: "published" },
      { label: "The same group by 2050", value: "347 million", source: "published" },
      { label: "Living alone", value: "5.7% \u2192 ~8.5M", source: "published" },
      { label: "Elderly BP patients not taking tablets as prescribed", value: "39\u201356%", source: "published" },
    ],
    points: [
      "Sources: UNFPA / IIPS India Ageing Report 2023; LASI Wave 1; studies of elderly BP patients in Karnataka and Udupi. Links are in the README.",
      "We reach her through her children, who set her up by voice; through her doctor, who gets the report; and through her ordinary phone, which needs no app.",
    ],
    close: "A number you cannot check is not worth showing.",
  },
  {
    id: "real",
    angle: 225,
    at: [-12.85, -13.44],
    kicker: "The fourth stone",
    title: "What is real here",
    lead: "The question worth asking about any demo, answered before it is asked.",
    points: [
      "Live: Wispr Flow transcription from the mic, the dictation bar, the watch and phone replies; the Gemini or Claude agent; Twilio calls and WhatsApp when keys are set.",
      "Simulated: the ten days before today on the dashboard, and calls when Twilio is not configured. Both are labelled on screen.",
      "Compressed: this world gives her 12 seconds to answer and about 2 seconds per contact. The app waits 60 seconds, then 45 per contact.",
      "Not faked: with no key, the app says \u201ckey not set\u201d and falls back to basic Hindi and English understanding. It never pretends.",
    ],
    close: "The model reads her words. Code decides the actions.",
  },
  {
    id: "cost",
    angle: 270,
    at: [-11.79, -13.88],
    kicker: "The fifth stone",
    title: "What each key unlocks",
    lead: "The whole app starts with docker compose up and no keys at all. Each key turns one part from basic to full.",
    points: [
      "No keys: dictate with the Wispr Flow app into the bar on any page. Check-ins, SOS and the dashboard all work; calls are simulated.",
      "Wispr Flow API key: the mic button, watch audio and spoken replies on phone calls are transcribed too.",
      "Gemini or Claude key: free-form understanding instead of keyword matching.",
      "Twilio: real calls, WhatsApp and SMS to the family and the doctor.",
    ],
    close: "Nothing breaks when a key is missing. It just says which one.",
  },
];

/**
 * The gallery floor under a point, found by raycast rather than written down.
 *
 * Casting from high above and taking the nearest hit lands on the museum
 * ROOF, not the floor, so this keeps only hits below the boards' top edge
 * (world -2.339, measured) and takes the highest of those — which is the floor
 * you stand on, and nothing above or beneath it.
 */
export function groundBelow(
  scene: THREE.Object3D,
  x: number,
  z: number,
  ray: THREE.Raycaster,
): number | null {
  ray.set(new THREE.Vector3(x, 30, z), new THREE.Vector3(0, -1, 0));
  const hit = ray
    .intersectObjects(scene.children, true)
    .find(
      (h) =>
        h.object.visible &&
        !h.object.userData?.camIgnore &&
        h.point.y < BOARD_TOP_Y,
    );
  return hit ? hit.point.y : null;
}

/** A torch bracket on a wall. Height is measured up from the raycast floor. */
export interface TorchSpot {
  id: string;
  at: [number, number];
  /** Facing, as a Y rotation: the torch leans out from the wall behind it. */
  rotationY: number;
}

/** How high above the floor a sconce sits. */
export const TORCH_HEIGHT = 1.15;

/**
 * Slide of the arch pair along -z (screen-right on approach) to centre the door.
 * 0 sat clearly left of the opening and -0.6 overshot to the right, so the
 * doorway's centre is between them.
 */
const ARCH_TORCH_SHIFT = -0.35;

/**
 * Five torches: a flanking pair at the gallery arch, and three inside, one to
 * a wall. Deliberately not one everywhere — a lit room is not the point, a
 * few pools of light are.
 *
 * The entrance pair straddles the `docs` arch hotspot (-7.86, -12.12) across
 * the z axis, because the gallery lies west of the arch so the doorway's width
 * runs north-south. The three inside sit on the measured wall centres from
 * `GALLERY_WALLS`, pushed off the wall by a small standoff.
 */
export const TORCHES: TorchSpot[] = [
  // Arch, either side of the opening. You approach the arch walking west, so
  // screen-right is -z: ARCH_TORCH_SHIFT slides the pair that way to sit
  // centred on the doorway. One number to change if it is still off.
  { id: "arch-n", at: [-7.86, -11.22 + ARCH_TORCH_SHIFT], rotationY: Math.PI / 2 },
  { id: "arch-s", at: [-7.86, -13.02 + ARCH_TORCH_SHIFT], rotationY: Math.PI / 2 },
  // Inside: front wall (midway between the two old plaque centres), back
  // wall, and the left wall.
  { id: "in-front", at: [-11.44, -9.47], rotationY: Math.PI },
  { id: "in-back", at: [-11.74, -15.04], rotationY: 0 },
  { id: "in-left", at: [-14.265, -12.57], rotationY: Math.PI / 2 },
];

/**
 * The bookshelf in the corner immediately left of the entrance.
 *
 * Measured: X 1.006 / Y 2.022 / Z 0.409 after node transforms, base already on
 * y = 0, origin off-centre at (-0.482, _, -0.184), front (its cabinet doors,
 * z ~ -0.355) facing -Z. So: no rotation, and the model is re-centred on its
 * footprint so `at` means the middle of the shelf.
 *
 * You enter facing -x, so left is +z: this is where the z = -9.588 wall meets
 * the open east side. For the opposite corner, set z to about -14.95.
 */
export const BOOKSHELF_SPOT = {
  at: [-9.9, -9.78] as [number, number],
  rotationY: 0,
  /** World units tall: twice the 0.58 table, just over the ~1.13 character. */
  height: 1.15,
};

/**
 * One step on a page's architecture plate.
 *
 * `icon` names a file in `public/world/icons`, the same set the Documentation
 * panel uses. `null` draws a plain dot.
 */
export interface PlateStep {
  icon: string | null;
  label: string;
  /** The call or artefact, set in the mono face under the label. */
  detail?: string;
}

/** A page in the tome on the table. */
export interface BookPage {
  id: string;
  numeral?: string;
  title: string;
  /** Opening paragraph. Its first letter is set as an illuminated capital. */
  lead: string;
  /** Second paragraph, where the page needs one. */
  body?: string;
  /** The architecture drawn with the real marks, top to bottom. */
  plate?: PlateStep[];
  /** The line in the margin — the thing a reader would ask about next. */
  aside?: string;
}

/**
 * The product, one page per stage, in the order her day happens.
 *
 * Same facts as `lib/wardstone.ts` and the README: if one changes, the others
 * have to.
 */
export const BOOK_PAGES: BookPage[] = [
  {
    id: "speaks",
    numeral: "I",
    title: "She Speaks",
    lead: "Once a day Suraksha asks how she is, out loud and in Hindi: on the website, on her watch, or by phoning her. She answers the way she would answer her daughter.",
    body: "\u201cBP ki goli le li, par uthte hi chakkar aaya.\u201d Wispr Flow turns that into text, with her medicine names and family names passed as context, so Amlodipine comes back spelled right.",
    plate: [
      { icon: "watch.svg", label: "Mic, watch or phone", detail: "16 kHz WAV" },
      { icon: "wispr.svg", label: "Wispr Flow", detail: "her words \u2192 text" },
      { icon: "agent.svg", label: "Check-in agent", detail: "set_fields{ \u2026 }" },
    ],
    aside: "One sentence, two answers: the morning dose was taken, and she was dizzy.",
  },
  {
    id: "fills",
    numeral: "II",
    title: "The Form Fills Itself",
    lead: "The fields light up as she talks. The agent asks for one missing thing at a time, takes corrections (\u201cnahi, shaam wali nahi li\u201d), and reads the whole form back before saving.",
    body: "A question she did not answer stays blank. Nothing is assumed taken, and no vital sign is invented: if the watch did not measure it, the form says so.",
    plate: [
      { icon: "form.svg", label: "Check-in form", detail: "care_session over /care" },
      { icon: "agent.svg", label: "Gemini or Claude", detail: "or the basic parser" },
      { icon: "speaker.svg", label: "Read-back", detail: "saved on \u201chaan\u201d" },
    ],
    aside: "Built from her profile, so a different patient gets different questions.",
  },
  {
    id: "rules",
    numeral: "III",
    title: "Rules, Not Guesses",
    lead: "Whether today is green, amber or red is decided in code: missed doses, chest pain or severe breathlessness, sugar above 300 or below 70, systolic above 180 or below 90.",
    body: "Amber sends a WhatsApp to her doctor and her son with what she actually said. Red calls the family. The model never makes that call.",
    plate: [
      { icon: "rules.svg", label: "classifyRisk()", detail: "green \u00b7 amber \u00b7 red" },
      { icon: "phone.svg", label: "Twilio", detail: "WhatsApp \u00b7 SMS \u00b7 call" },
    ],
    aside: "The model reads her words. Code decides what happens next.",
  },
  {
    id: "fall",
    numeral: "IV",
    title: "She Is Asked First",
    lead: "When the watch or her phone feels a fall, Suraksha does not phone anyone yet. It asks her, out loud: \u201cAmma ji, lagta hai aap gir gayi hain. Kya aap theek hain?\u201d",
    body: "\u201cMain theek hoon\u201d closes it, and nobody is called. Distress words, or 60 seconds of silence, start the chain. She may be on the floor and unable to reach her wrist.",
    plate: [
      { icon: "watch.svg", label: "Wear OS or phone", detail: "fall_detected" },
      { icon: "speaker.svg", label: "Asks her first", detail: "spoken in Hindi" },
      { icon: "wispr.svg", label: "Wispr Flow", detail: "her answer \u2192 text" },
    ],
    aside: "Silence is not read as \u201cfine\u201d.",
  },
  {
    id: "find",
    numeral: "V",
    title: "Finding Someone",
    lead: "One person at a time: Rahul, then Priya, then Sunita aunty. Each gets a real phone call that says what happened, and has 45 seconds to answer.",
    body: "They can press 1, tap \u201cI\u2019m on my way\u201d on the family page, or simply say \u201chaan, aa raha hoon\u201d on the call, which Wispr Flow transcribes. Only a person saying they are coming ends the chain.",
    plate: [
      { icon: "phone.svg", label: "Twilio call", detail: "<Say> + <Record>" },
      { icon: "wispr.svg", label: "Wispr Flow", detail: "\u201chaan, aa rahi hoon\u201d" },
      { icon: "people.svg", label: "Priya", detail: "on her way" },
    ],
    aside: "Nothing is acknowledged on anyone's behalf. Simulated calls are labelled simulated.",
  },
  {
    id: "doctor",
    numeral: "VI",
    title: "Her Doctor Sees It",
    lead: "Every check-in lands on one dashboard: doses taken, dizzy days, the sugar trend, and her own words from the last two weeks.",
    body: "Before her next visit, Dr. Rao gets a short report that can be read aloud or printed. The visit starts from what happened, not from \u201csab theek hai\u201d.",
    plate: [
      { icon: "chart.svg", label: "Dashboard", detail: "/doctor" },
    ],
    aside: "What it keeps is the shape of her fortnight, not a recording of her.",
  },
  {
    id: "quiet",
    title: "No Forms",
    lead: "She never typed a word, tapped a field or read a screen. She spoke, and the website did the rest.",
    body: "That is the whole product: the things an elder is asked to type, tap or fill in, done by voice.",
    aside: "India runs on voice.",
  },
];
