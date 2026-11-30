/**
 * Microphone capture for Wispr Flow: 16 kHz mono PCM16.
 * - Whole utterance as a WAV (REST path)
 * - Optional 1-second PCM packets + volume (Wispr streaming path)
 * - Simple voice-activity detection: auto-stop after ~1.2 s of silence once she has spoken
 */

export const TARGET_RATE = 16_000;

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

function downsample(input: Float32Array, fromRate: number): Float32Array {
  if (fromRate === TARGET_RATE) return input;
  const ratio = fromRate / TARGET_RATE;
  const outLen = Math.floor(input.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    // Average the source window (cheap low-pass) to limit aliasing
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j]!;
    out[i] = end > start ? sum / (end - start) : input[start] ?? 0;
  }
  return out;
}

function toPcm16(samples: Float32Array): Int16Array {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return pcm;
}

export function wavFromPcm16(pcm: Int16Array, rate = TARGET_RATE): Uint8Array {
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  const str = (o: number, t: string) => {
    for (let i = 0; i < t.length; i++) view.setUint8(o + i, t.charCodeAt(i));
  };
  str(0, "RIFF");
  view.setUint32(4, 36 + pcm.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, "data");
  view.setUint32(40, pcm.length * 2, true);
  new Int16Array(buffer, 44).set(pcm);
  return new Uint8Array(buffer);
}

export interface Recording {
  wavBase64: string;
  durationMs: number;
  heardSpeech: boolean;
}

export interface RecorderHandle {
  stop: () => Promise<Recording>;
  cancel: () => void;
}

export async function startRecorder(opts: {
  onLevel?: (rms: number) => void;
  /** Called once when silence after speech is detected (caller should stop). */
  onSilence?: () => void;
  /** 1-second PCM16 packets for streaming. */
  onPacket?: (packetBase64: string, volume: number) => void;
  silenceMs?: number;
}): Promise<RecorderHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  let ctx: AudioContext;
  try {
    ctx = new AudioContext();
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop());
    throw err;
  }
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0;

  const pcmChunks: Int16Array[] = [];
  let packetBuf: number[] = [];
  let packetPeak = 0;
  let heardSpeech = false;
  let silentSince = 0;
  let silenceFired = false;
  const started = performance.now();
  const silenceMs = opts.silenceMs ?? 1200;

  processor.onaudioprocess = (ev) => {
    const input = ev.inputBuffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i]! * input[i]!;
    const rms = Math.sqrt(sum / input.length);
    opts.onLevel?.(rms);

    const now = performance.now();
    if (rms > 0.025) {
      heardSpeech = true;
      silentSince = 0;
    } else if (heardSpeech) {
      if (!silentSince) silentSince = now;
      else if (!silenceFired && now - silentSince > silenceMs) {
        silenceFired = true;
        opts.onSilence?.();
      }
    }

    const pcm = toPcm16(downsample(new Float32Array(input), ctx.sampleRate));
    pcmChunks.push(pcm);
    if (opts.onPacket) {
      for (const v of pcm) packetBuf.push(v);
      packetPeak = Math.max(packetPeak, rms);
      while (packetBuf.length >= TARGET_RATE) {
        const packet = Int16Array.from(packetBuf.slice(0, TARGET_RATE));
        packetBuf = packetBuf.slice(TARGET_RATE);
        opts.onPacket(bytesToBase64(new Uint8Array(packet.buffer)), Math.min(1, packetPeak));
        packetPeak = 0;
      }
    }
  };

  source.connect(processor);
  processor.connect(mute);
  mute.connect(ctx.destination);
  if (ctx.state === "suspended") await ctx.resume();

  const teardown = async () => {
    processor.onaudioprocess = null;
    try {
      processor.disconnect();
      source.disconnect();
    } catch {
      /* already disconnected */
    }
    stream.getTracks().forEach((t) => t.stop());
    await ctx.close().catch(() => undefined);
  };

  return {
    async stop() {
      await teardown();
      // Flush the final partial packet, padded to a full second (Wispr wants equal packets)
      if (opts.onPacket && packetBuf.length > 0) {
        const packet = new Int16Array(TARGET_RATE);
        packet.set(packetBuf.slice(0, TARGET_RATE));
        opts.onPacket(bytesToBase64(new Uint8Array(packet.buffer)), Math.min(1, packetPeak));
        packetBuf = [];
      }
      const total = pcmChunks.reduce((n, c) => n + c.length, 0);
      const merged = new Int16Array(total);
      let off = 0;
      for (const c of pcmChunks) {
        merged.set(c, off);
        off += c.length;
      }
      return {
        wavBase64: bytesToBase64(wavFromPcm16(merged)),
        durationMs: performance.now() - started,
        heardSpeech,
      };
    },
    cancel() {
      void teardown();
    },
  };
}
