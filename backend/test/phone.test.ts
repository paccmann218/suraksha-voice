import { describe, expect, it } from "vitest";
import { encodeWav, parseWav, toWisprWavBase64 } from "../src/voice/audio.js";
import { classifyFamilyReply } from "../src/voice/phone.js";

function tone(rate: number, ms: number): Int16Array {
  const n = Math.round((rate * ms) / 1000);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000);
  return out;
}

/** 8 kHz μ-law WAV, as some phone recordings arrive. */
function muLawWav(samples: Int16Array, rate: number): Buffer {
  const enc = (s: number) => {
    const BIAS = 0x84;
    const sign = s < 0 ? 0x80 : 0;
    let v = Math.min(32635, Math.abs(s)) + BIAS;
    let exp = 7;
    for (let mask = 0x4000; (v & mask) === 0 && exp > 0; mask >>= 1) exp--;
    const mant = (v >> (exp + 3)) & 0x0f;
    return ~(sign | (exp << 4) | mant) & 0xff;
  };
  const buf = Buffer.alloc(44 + samples.length);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + samples.length, 4);
  buf.write("WAVEfmt ", 8, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(7, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate, 28);
  buf.writeUInt16LE(1, 32);
  buf.writeUInt16LE(8, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(samples.length, 40);
  samples.forEach((s, i) => (buf[44 + i] = enc(s)));
  return buf;
}

describe("phone audio → Wispr Flow format", () => {
  it("resamples an 8 kHz PCM call recording to 16 kHz mono WAV", () => {
    const wav = encodeWav({ sampleRate: 8000, samples: tone(8000, 1000) });
    const out = toWisprWavBase64(wav);
    const parsed = parseWav(Buffer.from(out.base64, "base64"));
    expect(parsed.sampleRate).toBe(16000);
    expect(parsed.samples.length).toBe(16000);
    expect(out.durationMs).toBe(1000);
    expect(out.rms).toBeGreaterThan(0.1);
  });

  it("decodes μ-law recordings", () => {
    const out = toWisprWavBase64(muLawWav(tone(8000, 500), 8000));
    expect(parseWav(Buffer.from(out.base64, "base64")).sampleRate).toBe(16000);
    expect(out.rms).toBeGreaterThan(0.1);
  });

  it("rejects non-WAV data", () => {
    expect(() => parseWav(Buffer.from("not audio at all, definitely not a wav file header"))).toThrow();
  });
});

describe("family reply on the alert call", () => {
  it.each([
    ["haan main aa raha hoon", "yes"],
    ["Yes, I'm on my way", "yes"],
    ["हाँ, मैं आ रही हूँ", "yes"],
    ["theek hai, abhi aata hoon, koi problem nahi", "yes"],
    ["nahi aa sakta, main Pune mein hoon", "no"],
    ["Sorry I can't, I'm at work", "no"],
    ["hello? kaun?", "unclear"],
    ["", "unclear"],
  ])("%s → %s", (text, expected) => {
    expect(classifyFamilyReply(text)).toBe(expected);
  });
});
