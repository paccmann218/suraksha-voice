import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config, env } from "../config.js";
import { buildCheckinForm } from "../care/form.js";
import { classifyRisk } from "../care/risk.js";
import type {
  Alert,
  CheckInRecord,
  Contact,
  FieldValue,
  Household,
  Profile,
} from "./types.js";

interface SeedHistoryDay {
  days_ago: number;
  doses: "all" | "missed_pm" | "missed_am";
  dizziness: "none" | "mild" | "severe";
  sugar: number | null;
  sleep: "good" | "ok" | "poor";
  notes: string;
}

interface SeedFile {
  profile: Profile;
  contacts: Contact[];
  simulated_history: SeedHistoryDay[];
}

type Listener = (h: Household) => void;

export function localDateKey(d = new Date(), timeZone = "Asia/Kolkata"): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Env overrides for contact phones: CONTACT_<ID>_PHONE, e.g. CONTACT_RAHUL_PHONE. */
function phoneFromEnv(contactId: string): string {
  return env(`CONTACT_${contactId.toUpperCase()}_PHONE`);
}

function buildSeedHousehold(seed: SeedFile): Household {
  const profile = seed.profile;
  const fields = buildCheckinForm(profile);
  const checkins: CheckInRecord[] = [];
  const sorted = [...seed.simulated_history].sort((a, b) => b.days_ago - a.days_ago);

  for (const day of sorted) {
    const when = new Date(Date.now() - day.days_ago * 86_400_000);
    when.setUTCHours(3, 15, 0, 0); // ~08:45 IST
    const values: Record<string, FieldValue> = {};
    for (const f of fields) values[f.id] = null;
    for (const f of fields.filter((x) => x.group === "medicines")) {
      const med = profile.medications.find((m) => m.id === f.med_id);
      const pm = med ? Number(med.time.slice(0, 2)) >= 12 : false;
      values[f.id] =
        (day.doses === "missed_pm" && pm) || (day.doses === "missed_am" && !pm) ? "missed" : "taken";
    }
    Object.assign(values, {
      dizziness: day.dizziness,
      chest_pain: "none",
      breathlessness: "none",
      pain: "none",
      fever: "none",
      sleep: day.sleep,
      meals: "normal",
      notes: day.notes,
    });
    if ("sugar_mgdl" in values) values.sugar_mgdl = day.sugar;
    const vitals = { heart_rate: null, spo2: null, steps: null };
    const r = classifyRisk(profile, fields, values, vitals, checkins);
    checkins.push({
      id: `seed-${day.days_ago}`,
      date: localDateKey(when, profile.timezone),
      completed_at: when.toISOString(),
      values,
      labels: Object.fromEntries(fields.map((f) => [f.id, f.label])),
      vitals,
      risk: r.risk,
      action: r.action,
      reasons: r.reasons,
      summary: r.summary,
      transcript: [],
      simulated: true,
      source: "seed",
    });
  }

  return {
    version: 1,
    profile,
    contacts: seed.contacts.map((c) => ({ ...c, phone: c.phone || "" })),
    checkins,
    alerts: [],
  };
}

export class HouseholdStore {
  private data: Household;
  private listeners = new Set<Listener>();
  private readonly file: string;

  constructor(private readonly dataDir = config.dataDir, private readonly seedFile = config.seedFile) {
    this.file = path.join(dataDir, "household.json");
    this.data = this.load();
  }

  private readSeed(): Household {
    const seed = JSON.parse(fs.readFileSync(this.seedFile, "utf8")) as SeedFile;
    return buildSeedHousehold(seed);
  }

  /** Seed only when the file is missing or unreadable. Live data is never wiped automatically. */
  private load(): Household {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, "utf8")) as Household;
      if (raw?.version === 1 && raw.profile && Array.isArray(raw.checkins)) return raw;
      console.warn("[store] household.json has an unknown shape — keeping a backup and reseeding");
      fs.copyFileSync(this.file, `${this.file}.bak-${Date.now()}`);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        console.warn("[store] could not read household.json:", (err as Error).message);
      }
    }
    const seeded = this.readSeed();
    this.write(seeded);
    console.log(`[store] seeded ${seeded.checkins.length} simulated days for ${seeded.profile.full_name}`);
    return seeded;
  }

  private write(h: Household): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const json = JSON.stringify(h, null, 2);
    const tmp = `${this.file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
    fs.writeFileSync(tmp, json);
    // Atomic on Linux (Docker). Windows can refuse a rename while another
    // process is replacing the same file (EPERM/EBUSY): retry, then write in place.
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        fs.renameSync(tmp, this.file);
        return;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES") throw err;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * (attempt + 1));
      }
    }
    fs.writeFileSync(this.file, json);
    fs.rmSync(tmp, { force: true });
  }

  private commit(): void {
    this.write(this.data);
    const snap = this.get();
    for (const l of this.listeners) l(snap);
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  get(): Household {
    const h = structuredClone(this.data);
    h.contacts = h.contacts.map((c) => ({ ...c, phone: phoneFromEnv(c.id) || c.phone }));
    if (!h.profile.phone) h.profile.phone = env("CONTACT_PATIENT_PHONE") || undefined;
    return h;
  }

  profile(): Profile {
    return this.get().profile;
  }

  contacts(): Contact[] {
    return this.get().contacts.sort((a, b) => a.order - b.order);
  }

  contact(id: string): Contact | undefined {
    return this.contacts().find((c) => c.id === id);
  }

  checkins(): CheckInRecord[] {
    return this.get().checkins.sort((a, b) => a.completed_at.localeCompare(b.completed_at));
  }

  updateProfile(patch: Partial<Profile>): Profile {
    const next = { ...this.data.profile, ...patch, id: this.data.profile.id };
    if (!next.name?.trim() || !next.full_name?.trim()) throw new Error("name and full_name are required");
    next.medications = (next.medications ?? []).map((m, i) => ({
      id: (m.id || `med_${i}_${m.name}`).toLowerCase().replace(/[^a-z0-9_]+/g, "_"),
      name: String(m.name ?? "").trim(),
      time: /^\d{2}:\d{2}$/.test(m.time) ? m.time : "08:00",
      purpose: m.purpose?.trim() || undefined,
    })).filter((m) => m.name);
    next.conditions = (next.conditions ?? []).map((c) => String(c).trim()).filter(Boolean);
    this.data.profile = next;
    this.commit();
    return this.profile();
  }

  replaceContacts(contacts: Contact[]): Contact[] {
    this.data.contacts = contacts
      .map((c, i) => ({
        id: (c.id || c.name).toLowerCase().replace(/[^a-z0-9_]+/g, "_"),
        name: String(c.name ?? "").trim(),
        relation: String(c.relation ?? "").trim(),
        role: (["family", "neighbour", "doctor", "emergency"] as const).includes(c.role) ? c.role : "family",
        order: Number.isFinite(c.order) ? c.order : i + 1,
        city: c.city?.trim() || undefined,
        phone: String(c.phone ?? "").trim(),
      }))
      .filter((c) => c.name);
    this.commit();
    return this.contacts();
  }

  addCheckin(record: CheckInRecord): void {
    this.data.checkins.push(record);
    this.data.checkins = this.data.checkins.slice(-120);
    this.commit();
  }

  addAlert(alert: Omit<Alert, "id" | "at">): Alert {
    const full: Alert = { id: randomUUID(), at: new Date().toISOString(), ...alert };
    this.data.alerts.push(full);
    this.data.alerts = this.data.alerts.slice(-200);
    this.commit();
    return full;
  }

  /** Explicit demo reset — the only path that discards live data. */
  resetToSeed(): Household {
    this.data = this.readSeed();
    this.commit();
    return this.get();
  }
}

export const householdStore = new HouseholdStore();
