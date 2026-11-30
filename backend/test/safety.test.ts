import { describe, expect, it } from "vitest";
import { detectDistress, soundsOkay } from "../src/agent/safety.js";

describe("safety floor", () => {
  it.each([
    "I fell and I can't get up",
    "help me please",
    "main gir gayi",
    "uth nahi pa rahi hoon",
    "seene mein dard ho raha hai",
    "मैं गिर गई",
    "सीने में दर्द है",
    "bachao",
  ])("opens SOS for %s", (text) => {
    expect(detectDistress(text)).not.toBeNull();
  });

  it.each([
    "no chest pain today",
    "seene mein dard nahi hai",
    "सीने में दर्द नहीं है",
    "help me fill the form",
    "BP ki goli le li",
    "open the doctor dashboard",
  ])("stays calm for %s", (text) => {
    expect(detectDistress(text)).toBeNull();
  });

  it("recognises 'I'm okay' in Hindi and English", () => {
    expect(soundsOkay("main theek hoon")).toBe(true);
    expect(soundsOkay("I'm okay")).toBe(true);
    expect(soundsOkay("mujhe chot lagi hai")).toBe(false);
  });
});
