import type {
  CareAction,
  CheckInRecord,
  FieldValue,
  Profile,
  RiskLevel,
  Vitals,
} from "../household/types.js";
import type { FormField } from "./form.js";

export interface RiskResult {
  risk: RiskLevel;
  action: CareAction;
  reasons: string[];
  summary: string;
}

const RANK: Record<RiskLevel, number> = { green: 0, amber: 1, red: 2 };

/**
 * Deterministic risk rules. The model never decides risk: it only fills the form.
 * Thresholds are conservative screening cut-offs for an elder with BP/diabetes,
 * not a diagnosis.
 */
export function classifyRisk(
  profile: Profile,
  fields: FormField[],
  values: Record<string, FieldValue>,
  vitals: Vitals,
  prior: CheckInRecord[]
): RiskResult {
  let risk = "green" as RiskLevel;
  const reasons: string[] = [];
  const bump = (level: RiskLevel, reason: string) => {
    if (RANK[level] > RANK[risk]) risk = level;
    reasons.push(reason);
  };
  const v = (id: string) => values[id] ?? null;

  // Medicines
  const missed = fields.filter((f) => f.group === "medicines" && v(f.id) === "missed");
  for (const f of missed) {
    const med = profile.medications.find((m) => m.id === f.med_id);
    bump("amber", `Missed ${med?.name ?? f.label}${med?.time ? ` (${med.time})` : ""}`);
  }

  // Red-flag symptoms
  if (v("chest_pain") === "severe") bump("red", "Severe chest pain or pressure");
  else if (v("chest_pain") === "mild") bump("amber", "Mild chest discomfort");
  if (v("breathlessness") === "severe") bump("red", "Severe breathlessness");
  else if (v("breathlessness") === "mild") bump("amber", "Mild breathlessness");
  if (v("fever") === "high") bump("red", "High fever");
  else if (v("fever") === "mild") bump("amber", "Mild fever or chills");
  if (v("pain") === "severe") bump("amber", `Severe pain${v("pain_where") ? ` (${v("pain_where")})` : ""}`);
  if (v("wound") === "discharge") bump("red", "Discharge from the wound");
  else if (v("wound") === "redness") bump("amber", "Redness or swelling at the wound");

  // Dizziness: severe is urgent; repeated mild dizziness is a pattern worth a review
  const recent = prior.slice(-6);
  const dizzyDays = recent.filter((c) => c.values.dizziness === "mild" || c.values.dizziness === "severe").length;
  if (v("dizziness") === "severe") bump("red", "Severe dizziness (fall risk)");
  else if (v("dizziness") === "mild") {
    if (dizzyDays >= 2) bump("amber", `Dizziness again — ${dizzyDays + 1} of the last ${recent.length + 1} days (possible BP medicine side effect)`);
    else reasons.push("Mild dizziness today");
  }

  // Readings
  const sugar = typeof v("sugar_mgdl") === "number" ? (v("sugar_mgdl") as number) : null;
  if (sugar !== null) {
    if (sugar >= 300) bump("red", `Very high sugar: ${sugar} mg/dL`);
    else if (sugar < 70) bump("red", `Low sugar: ${sugar} mg/dL`);
    else if (sugar >= 250) bump("amber", `High sugar: ${sugar} mg/dL`);
  }
  const sys = typeof v("bp_systolic") === "number" ? (v("bp_systolic") as number) : null;
  if (sys !== null) {
    if (sys >= 180) bump("red", `Very high BP: ${sys}${typeof v("bp_diastolic") === "number" ? `/${v("bp_diastolic")}` : ""}`);
    else if (sys < 90) bump("red", `Low BP: ${sys}`);
    else if (sys >= 160) bump("amber", `High BP: ${sys}`);
  }

  // Day
  if (v("meals") === "skipped" && profile.medications.some((m) => /metformin|insulin|glim/i.test(m.name))) {
    bump("amber", "Skipped meals while on sugar medicine (risk of low sugar)");
  }
  if (v("sleep") === "poor") reasons.push("Poor sleep last night");

  // Watch vitals, only when actually measured
  if (vitals.spo2 !== null && vitals.spo2 < 92) bump("red", `Low SpO₂ from the watch: ${vitals.spo2}%`);
  if (vitals.heart_rate !== null && (vitals.heart_rate > 120 || vitals.heart_rate < 45)) {
    bump("amber", `Unusual resting heart rate from the watch: ${vitals.heart_rate}`);
  }

  // Adherence trend
  const missedRecent = recent.reduce(
    (n, c) => n + Object.entries(c.values).filter(([k, val]) => k.startsWith("dose_") && val === "missed").length,
    0
  );
  if (missedRecent >= 3 && missed.length > 0) {
    bump("amber", `${missedRecent + missed.length} missed doses in the last week`);
  }

  const action: CareAction =
    risk === "red" ? "escalate" : risk === "amber" ? "recommend_doctor_review" : "continue_monitoring";

  const summary =
    reasons.length === 0
      ? "All medicines taken, no worrying symptoms."
      : reasons.slice(0, 3).join("; ") + (reasons.length > 3 ? "…" : "");

  return { risk, action, reasons, summary };
}
