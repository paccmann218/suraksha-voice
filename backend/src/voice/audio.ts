/**
 * Audio plumbing for Wispr Flow, which wants 16 kHz mono 16-bit WAV.
 * Phone-call recordings from Twilio arrive as 8 kHz WAV (PCM or μ-law), so
 * they are decoded, mixed to mono and resampled here before transcription.
 */

export interface PcmAudio {
  sampleRate: number;
  samples: Int16Array;
}

function muLawToPcm(u: number): number {
  u = ~u & 0xff;
  const sign = u & 0x80;
  const exponent = (u >> 4) & 0x07;
  const mantissa = u & 0x0f;
  let sample = ((mantissa << 3) + 0x84) << exponent;
  sample -= 0x84;
  return sign ? -sample : sample;
}

/** Parse a RIFF/WAVE buffer (PCM 8/16-bit or μ-law), mixing channels to mono. */
export function parseWav(buf: Buffer): PcmAudio {
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Not a WAV file");
  }
  let offset = 12;
  let format = 1;
  let channels = 1;
  let sampleRate = 8000;
  let bits = 16;
  let data: Buffer | null = null;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt ") {
      format = buf.readUInt16LE(body);
      channels = buf.readUInt16LE(body + 2);
      sampleRate = buf.readUInt32LE(body + 4);
      bits = buf.readUInt16LE(body + 14);
    } else if (id === "data") {
      data = buf.subarray(body, Math.min(buf.length, body + size));
      break;
    }
    offset = body + size + (size % 2);
  }
  if (!data) throw new Error("WAV has no data chunk");

  const bytesPerSample = format === 7 ? 1 : bits / 8;
  const frames = Math.floor(data.length / (bytesPerSample * channels));
  const out = new Int16Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      const at = (i * channels + c) * bytesPerSample;
      if (format === 7) sum += muLawToPcm(data[at]!);
      else if (bits === 16) sum += data.readInt16LE(at);
      else if (bits === 8) sum += (data[at]! - 128) << 8;
      else throw new Error(`Unsupported WAV: ${bits}-bit format ${format}`);
    }
    out[i] = Math.max(-32768, Math.min(32767, Math.round(sum / channels)));
  }
  return { sampleRate, samples: out };
}

export function resample(audio: PcmAudio, target = 16_000): PcmAudio {
  if (audio.sampleRate === target) return audio;
  const ratio = audio.sampleRate / target;
  const len = Math.max(1, Math.floor(audio.samples.length / ratio));
  const out = new Int16Array(len);
  for (let i = 0; i < len; i++) {
    const pos = i * ratio;
    const lo = Math.floor(pos);
    const hi = Math.min(lo + 1, audio.samples.length - 1);
    const frac = pos - lo;
    out[i] = Math.round(audio.samples[lo]! * (1 - frac) + audio.samples[hi]! * frac);
  }
  return { sampleRate: target, samples: out };
}

export function encodeWav(audio: PcmAudio): Buffer {
  const dataLen = audio.samples.length * 2;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataLen, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(audio.sampleRate, 24);
  buf.writeUInt32LE(audio.sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataLen, 40);
  for (let i = 0; i < audio.samples.length; i++) buf.writeInt16LE(audio.samples[i]!, 44 + i * 2);
  return buf;
}

/** Any WAV → base64 16 kHz mono PCM16 WAV, ready for Wispr Flow. */
export function toWisprWavBase64(wav: Buffer): { base64: string; durationMs: number; rms: number } {
  const pcm = resample(parseWav(wav));
  let sq = 0;
  for (const s of pcm.samples) sq += (s / 32768) ** 2;
  return {
    base64: encodeWav(pcm).toString("base64"),
    durationMs: Math.round((pcm.samples.length / pcm.sampleRate) * 1000),
    rms: Math.sqrt(sq / Math.max(1, pcm.samples.length)),
  };
}
