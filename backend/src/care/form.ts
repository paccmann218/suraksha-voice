import type { FieldValue, Profile } from "../household/types.js";

/**
 * The daily health check-in form. Today a nurse or family member fills this in
 * on a phone call or a paper sheet; here she answers out loud and the agent
 * fills it. The fields come from HER profile (conditions, medicines), never a
 * fixed script.
 */

export type FieldType = "choice" | "number" | "text";
export type FieldGroup = "medicines" | "symptoms" | "readings" | "day" | "notes";

export interface FieldOption {
  value: string;
  label: string;
  label_hi: string;
}

export interface FormField {
  id: string;
  label: string;
  label_hi: string;
  type: FieldType;
  group: FieldGroup;
  required: boolean;
  options?: FieldOption[];
  min?: number;
  max?: number;
  unit?: string;
  /** For dose fields: the medication id. */
  med_id?: string;
  hint?: string;
}

const LEVEL: FieldOption[] = [
  { value: "none", label: "None", label_hi: "नहीं" },
  { value: "mild", label: "Mild", label_hi: "थोड़ा" },
  { value: "severe", label: "Severe", label_hi: "बहुत" },
];

const DOSE: FieldOption[] = [
  { value: "taken", label: "Taken", label_hi: "ले ली" },
  { value: "missed", label: "Missed", label_hi: "छूट गई" },
  { value: "not_yet", label: "Not yet due", label_hi: "अभी नहीं" },
];

export function hasDiabetes(profile: Profile): boolean {
  return profile.conditions.some((c) => /diabet|sugar|मधुमेह|शुगर/i.test(c));
}

export function hasHypertension(profile: Profile): boolean {
  return profile.conditions.some((c) => /hypertens|\bbp\b|blood pressure|रक्तचाप/i.test(c));
}

export function hasRecentSurgery(profile: Profile): boolean {
  return profile.conditions.some((c) => /surgery|post-?op|replacement|operation|wound|stitches/i.test(c));
}

export function buildCheckinForm(profile: Profile): FormField[] {
  const fields: FormField[] = [];

  for (const med of [...profile.medications].sort((a, b) => a.time.localeCompare(b.time))) {
    fields.push({
      id: `dose_${med.id}`,
      label: `${med.name} · ${med.time}`,
      label_hi: `${med.name} · ${med.time}`,
      type: "choice",
      group: "medicines",
      required: true,
      options: DOSE,
      med_id: med.id,
      hint: med.purpose,
    });
  }

  fields.push(
    { id: "dizziness", label: "Dizziness", label_hi: "चक्कर", type: "choice", group: "symptoms", required: true, options: LEVEL },
    { id: "chest_pain", label: "Chest pain or pressure", label_hi: "सीने में दर्द", type: "choice", group: "symptoms", required: true, options: LEVEL },
    { id: "breathlessness", label: "Breathlessness", label_hi: "साँस फूलना", type: "choice", group: "symptoms", required: true, options: LEVEL },
    { id: "pain", label: "Any other pain", label_hi: "कोई और दर्द", type: "choice", group: "symptoms", required: true, options: LEVEL },
    { id: "pain_where", label: "Where it hurts", label_hi: "दर्द कहाँ है", type: "text", group: "symptoms", required: false },
    {
      id: "fever",
      label: "Fever or chills",
      label_hi: "बुखार",
      type: "choice",
      group: "symptoms",
      required: true,
      options: [
        { value: "none", label: "None", label_hi: "नहीं" },
        { value: "mild", label: "Mild", label_hi: "हल्का" },
        { value: "high", label: "High", label_hi: "तेज़" },
      ],
    }
  );

  if (hasRecentSurgery(profile)) {
    fields.push({
      id: "wound",
      label: "Wound / stitches",
      label_hi: "घाव / टांके",
      type: "choice",
      group: "symptoms",
      required: true,
      options: [
        { value: "fine", label: "Looks fine", label_hi: "ठीक है" },
        { value: "redness", label: "Red or swollen", label_hi: "लाल / सूजन" },
        { value: "discharge", label: "Pus or discharge", label_hi: "पस / रिसाव" },
      ],
    });
  }

  if (hasDiabetes(profile)) {
    fields.push({ id: "sugar_mgdl", label: "Sugar reading", label_hi: "शुगर रीडिंग", type: "number", group: "readings", required: false, min: 30, max: 600, unit: "mg/dL" });
  }
  if (hasHypertension(profile)) {
    fields.push(
      { id: "bp_systolic", label: "BP (upper)", label_hi: "बीपी (ऊपर)", type: "number", group: "readings", required: false, min: 60, max: 260, unit: "mmHg" },
      { id: "bp_diastolic", label: "BP (lower)", label_hi: "बीपी (नीचे)", type: "number", group: "readings", required: false, min: 30, max: 160, unit: "mmHg" }
    );
  }

  fields.push(
    {
      id: "sleep",
      label: "Sleep last night",
      label_hi: "रात की नींद",
      type: "choice",
      group: "day",
      required: true,
      options: [
        { value: "good", label: "Good", label_hi: "अच्छी" },
        { value: "ok", label: "Okay", label_hi: "ठीक-ठाक" },
        { value: "poor", label: "Poor", label_hi: "खराब" },
      ],
    },
    {
      id: "meals",
      label: "Meals today",
      label_hi: "आज का खाना",
      type: "choice",
      group: "day",
      required: true,
      options: [
        { value: "normal", label: "Normal", label_hi: "रोज़ जैसा" },
        { value: "less", label: "Less than usual", label_hi: "कम" },
        { value: "skipped", label: "Skipped meals", label_hi: "नहीं खाया" },
      ],
    },
    { id: "notes", label: "In her own words", label_hi: "उनके शब्दों में", type: "text", group: "notes", required: false }
  );

  return fields;
}

/** Validate and normalise one answer. Returns undefined when invalid. */
export function coerceFieldValue(field: FormField, raw: unknown): FieldValue | undefined {
  if (raw === null || raw === "") return null;
  if (field.type === "choice") {
    const v = String(raw).trim().toLowerCase().replace(/\s+/g, "_");
    const hit = field.options?.find((o) => o.value === v || o.label.toLowerCase() === String(raw).trim().toLowerCase());
    return hit ? hit.value : undefined;
  }
  if (field.type === "number") {
    const n = typeof raw === "number" ? raw : Number(String(raw).replace(/[^\d.]/g, ""));
    if (!Number.isFinite(n)) return undefined;
    if (field.min !== undefined && n < field.min) return undefined;
    if (field.max !== undefined && n > field.max) return undefined;
    return Math.round(n);
  }
  const text = String(raw).trim();
  return text ? text.slice(0, 600) : null;
}

export function missingRequired(fields: FormField[], values: Record<string, FieldValue>): FormField[] {
  return fields.filter((f) => f.required && (values[f.id] === null || values[f.id] === undefined));
}

export function optionLabel(field: FormField, value: FieldValue, lang: "hi" | "en"): string {
  if (value === null || value === undefined) return lang === "hi" ? "—" : "—";
  if (field.type === "choice") {
    const o = field.options?.find((x) => x.value === value);
    if (o) return lang === "hi" ? o.label_hi : o.label;
  }
  return `${value}${field.unit ? ` ${field.unit}` : ""}`;
}
