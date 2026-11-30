/**
 * Phone fall detection from the accelerometer (DeviceMotionEvent), ported from
 * the Wear OS FallDetector. Two patterns count as a fall:
 *   1. free fall (|a| < freeFallMax for freeFallMinMs) followed by an impact (> impactMin)
 *   2. stillness (|a| < stillMax for stillMinMs) followed by a hard spike (> spikeMin)
 * Thresholds live in one object so they can be tuned in one place.
 */

export const FALL_CONFIG = {
  /** m/s² — near-weightless */
  freeFallMax: 3.0,
  freeFallMinMs: 80,
  /** impact must follow free fall within this window */
  impactWindowMs: 1000,
  impactMin: 18.0,
  stillMax: 11.5,
  stillMinMs: 400,
  /** readings above this break "stillness" */
  stillResetAbove: 14.0,
  spikeMin: 20.0,
  cooldownMs: 20_000,
};

export type FallPattern = "free_fall_impact" | "impact_after_stillness";

export interface FallDetectorHandle {
  stop: () => void;
}

export function fallDetectionSupported(): boolean {
  return typeof window !== "undefined" && "DeviceMotionEvent" in window;
}

/** iOS needs an explicit permission prompt from a tap. */
export async function requestMotionPermission(): Promise<boolean> {
  const DME = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
  if (DME?.requestPermission) {
    try {
      return (await DME.requestPermission()) === "granted";
    } catch {
      return false;
    }
  }
  return fallDetectionSupported();
}

export function startFallDetector(onFall: (pattern: FallPattern, peak: number) => void, onSample?: (magnitude: number) => void): FallDetectorHandle {
  const c = FALL_CONFIG;
  let freeFallStart = 0;
  let freeFallEnd = 0;
  let stillStart = 0;
  let lastFire = 0;

  const handler = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null || a.z == null) return;
    const mag = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
    const now = performance.now();
    onSample?.(mag);
    if (now - lastFire < c.cooldownMs) return;

    // Pattern 1: free fall → impact
    if (mag < c.freeFallMax) {
      if (!freeFallStart) freeFallStart = now;
      freeFallEnd = now;
    } else if (freeFallStart) {
      const fellLongEnough = freeFallEnd - freeFallStart >= c.freeFallMinMs;
      if (fellLongEnough && mag > c.impactMin && now - freeFallEnd <= c.impactWindowMs) {
        lastFire = now;
        freeFallStart = 0;
        stillStart = 0;
        onFall("free_fall_impact", mag);
        return;
      }
      if (now - freeFallEnd > c.impactWindowMs) freeFallStart = 0;
    }

    // Pattern 2: stillness → spike
    if (mag > c.spikeMin && stillStart && now - stillStart >= c.stillMinMs) {
      lastFire = now;
      stillStart = 0;
      onFall("impact_after_stillness", mag);
      return;
    }
    if (mag < c.stillMax) {
      if (!stillStart) stillStart = now;
    } else if (mag > c.stillResetAbove) {
      stillStart = 0;
    }
  };

  window.addEventListener("devicemotion", handler);
  return { stop: () => window.removeEventListener("devicemotion", handler) };
}
