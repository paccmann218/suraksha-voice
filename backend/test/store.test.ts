import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HouseholdStore } from "../src/household/store.js";

const seed = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../seed/household.json");

describe("household store", () => {
  it("seeds labelled simulated history only when missing, and keeps live data across restarts", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "suraksha-store-"));
    const a = new HouseholdStore(dir, seed);
    const seeded = a.checkins();
    expect(seeded.length).toBe(10);
    expect(seeded.every((c) => c.simulated)).toBe(true);

    a.addCheckin({ ...seeded[0]!, id: "live-1", simulated: false, source: "voice", completed_at: new Date().toISOString() });
    const b = new HouseholdStore(dir, seed); // a restart
    expect(b.checkins().some((c) => c.id === "live-1")).toBe(true);
    expect(b.checkins().length).toBe(11);

    b.resetToSeed();
    expect(new HouseholdStore(dir, seed).checkins().length).toBe(10);
  });
});
