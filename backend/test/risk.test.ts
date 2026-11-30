import { describe, expect, it } from "vitest";
import { buildCheckinForm } from "../src/care/form.js";
import { classifyRisk } from "../src/care/risk.js";
import type { FieldValue, Profile } from "../src/household/types.js";

const profile: Profile = {
  id: "amma",
  name: "Amma",
  full_name: "Kamala Sharma",
  age: 72,
  address: "Bengaluru",
  language: "hi-IN",
  timezone: "Asia/Kolkata",
  conditions: ["Hypertension", "Type 2 diabetes"],
  medications: [
    { id: "aml_am", name: "Amlodipine 5 mg", time: "08:00" },
    { id: "met_pm", name: "Metformin 500 mg", time: "20:30" },
  ],
};
const fields = buildCheckinForm(profile);
const noVitals = { heart_rate: null, spo2: null, steps: null };
const base = (): Record<string, FieldValue> => ({
  dose_aml_am: "taken",
  dose_met_pm: "not_yet",
  dizziness: "none",
  chest_pain: "none",
  breathlessness: "none",
  pain: "none",
  fever: "none",
  sleep: "good",
  meals: "normal",
});

describe("form", () => {
  it("builds fields from her profile", () => {
    const ids = fields.map((f) => f.id);
    expect(ids).toContain("dose_aml_am");
    expect(ids).toContain("sugar_mgdl");
    expect(ids).toContain("bp_systolic");
    expect(ids).not.toContain("wound");
  });
});

describe("classifyRisk", () => {
  it("green when everything is fine", () => {
    expect(classifyRisk(profile, fields, base(), noVitals, []).risk).toBe("green");
  });
  it("amber for a missed dose, naming the medicine", () => {
    const r = classifyRisk(profile, fields, { ...base(), dose_aml_am: "missed" }, noVitals, []);
    expect(r.risk).toBe("amber");
    expect(r.reasons[0]).toContain("Amlodipine");
  });
  it("red for severe chest pain or very high sugar", () => {
    expect(classifyRisk(profile, fields, { ...base(), chest_pain: "severe" }, noVitals, []).risk).toBe("red");
    expect(classifyRisk(profile, fields, { ...base(), sugar_mgdl: 320 }, noVitals, []).action).toBe("escalate");
  });
  it("unanswered fields are never treated as answers", () => {
    const r = classifyRisk(profile, fields, { ...base(), dose_aml_am: null }, noVitals, []);
    expect(r.risk).toBe("green");
    expect(r.reasons.join(" ")).not.toContain("Missed");
  });
});
