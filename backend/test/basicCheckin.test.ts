import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseBasic } from "../src/care/basicCheckin.js";
import { buildCheckinForm } from "../src/care/form.js";
import type { FieldValue, Profile } from "../src/household/types.js";

const seed = JSON.parse(
  fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../seed/household.json"), "utf8")
) as { profile: Profile };
const profile = seed.profile;
const fields = buildCheckinForm(profile);
const empty = (): Record<string, FieldValue> => Object.fromEntries(fields.map((f) => [f.id, null]));

/** 10:00 in the morning: morning doses due, evening doses not yet. */
const parse = (text: string, asking: string | null = null, values = empty()) =>
  Object.fromEntries(parseBasic(text, { profile, fields, values, asking, nowMinutes: 10 * 60 }).updates.map((u) => [u.id, u.value]));

describe("basic mode (no AI key) — Hindi / Hinglish / English", () => {
  it("one sentence fills the dose and the symptom", () => {
    expect(parse("BP ki goli le li, par uthte hi chakkar aaya")).toEqual({ dose_amlodipine_am: "taken", dizziness: "mild" });
  });

  it("morning medicines taken, evening not yet", () => {
    expect(parse("subah ki saari dawai le li")).toEqual({ dose_amlodipine_am: "taken", dose_metformin_am: "taken" });
    expect(parse("raat wali goli abhi nahi li, baad mein lungi")).toEqual({ dose_metformin_pm: "not_yet", dose_amlodipine_pm: "not_yet" });
  });

  it("'nahi' to a dose that isn't due yet means not yet; 'raat wali' covers the evening doses", () => {
    expect(parse("nahi", "dose_amlodipine_pm")).toEqual({ dose_amlodipine_pm: "not_yet" });
    expect(parse("nahi", "dose_amlodipine_am")).toEqual({ dose_amlodipine_am: "missed" });
    expect(parse("raat wali abhi nahi li")).toEqual({ dose_metformin_pm: "not_yet", dose_amlodipine_pm: "not_yet" });
  });

  it("a forgotten dose is missed", () => {
    expect(parse("sugar ki goli bhool gayi")).toEqual({ dose_metformin_am: "missed" });
  });

  it("negation stays in its own clause", () => {
    expect(parse("seene mein dard nahi hai, lekin bahut chakkar aa raha hai")).toEqual({ chest_pain: "none", dizziness: "severe" });
    expect(parse("ghutne mein thoda dard hai")).toEqual({ pain: "mild", pain_where: "ghutne" });
  });

  it("fever and breath, in Devanagari too", () => {
    expect(parse("तेज़ बुखार है")).toEqual({ fever: "high" });
    expect(parse("saans theek hai, koi dikkat nahi", "breathlessness")).toMatchObject({ breathlessness: "none" });
  });

  it("readings with numbers", () => {
    expect(parse("sugar 182 aayi thi")).toEqual({ sugar_mgdl: 182 });
    expect(parse("BP 150 by 90")).toMatchObject({ bp_systolic: 150, bp_diastolic: 90 });
    expect(parse("145", "sugar_mgdl")).toEqual({ sugar_mgdl: 145 });
  });

  it("sleep and meals", () => {
    expect(parse("raat ko neend achhi aayi")).toEqual({ sleep: "good" });
    expect(parse("neend baar baar toot gayi")).toEqual({ sleep: "poor" });
    expect(parse("khana thoda kam khaya")).toEqual({ meals: "less" });
  });

  it("short haan / nahi answers the question that was asked", () => {
    expect(parse("haan", "dose_amlodipine_am")).toEqual({ dose_amlodipine_am: "taken" });
    expect(parse("le li", "dose_metformin_am")).toEqual({ dose_metformin_am: "taken" });
    expect(parse("nahi", "dizziness")).toEqual({ dizziness: "none" });
    expect(parse("ji haan", "dizziness")).toEqual({ dizziness: "mild" });
  });

  it("'no problems' while asked about symptoms clears the symptom questions", () => {
    expect(parse("sab theek hai, koi takleef nahi", "chest_pain")).toMatchObject({
      chest_pain: "none",
      breathlessness: "none",
      pain: "none",
      fever: "none",
      dizziness: "none",
    });
  });

  it("never guesses: unrelated words fill nothing and are kept as a note", () => {
    const r = parseBasic("aaj beta aane wala hai", { profile, fields, values: empty(), asking: "dizziness", nowMinutes: 600 });
    expect(r.updates).toEqual([]);
    expect(r.note).toBe("aaj beta aane wala hai");
  });
});
