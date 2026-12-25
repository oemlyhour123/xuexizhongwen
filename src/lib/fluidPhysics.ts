// Pure, Node-safe fluid interaction physics helpers (zero DOM/window dependencies).
// Distances are in CSS pixels, time in milliseconds unless noted, velocity in px/s.

/**
 * Rubber-band resistance for overscroll past a boundary.
 * Asymptotically approaches `dimension * constant` as |overshoot| grows.
 */
export function rubberbandOffset(overshoot: number, dimension: number, constant = 0.55): number {
  if (
    !Number.isFinite(overshoot) ||
    overshoot === 0 ||
    !Number.isFinite(dimension) ||
    dimension <= 0 ||
    !Number.isFinite(constant) ||
    constant <= 0
  ) {
    return 0;
  }
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/**
 * Exponential-decay momentum projection (UIScrollView-style).
 * `decelerationRate` is the per-millisecond retention factor (e.g. 0.998).
 */
export function projectMomentum(velocityPxPerSec: number, decelerationRate = 0.998): number {
  if (!Number.isFinite(velocityPxPerSec) || velocityPxPerSec === 0) {
    return 0;
  }
  const d = Math.min(0.9995, Math.max(0.5, decelerationRate));
  return ((velocityPxPerSec / 1000) * d) / (1 - d);
}

/**
 * Estimate pointer velocity (px/s) from recent samples, using only samples within
 * `windowMs` of the newest sample. Returns 0 when no reliable estimate exists.
 */
export function computePointerVelocity(
  samples: ReadonlyArray<{ y: number; t: number }>,
  windowMs = 100
): number {
  if (!Array.isArray(samples) || samples.length < 2 || !Number.isFinite(windowMs) || windowMs <= 0) {
    return 0;
  }
  const latest = samples[samples.length - 1];
  if (!latest || !Number.isFinite(latest.y) || !Number.isFinite(latest.t)) return 0;

  // Walk backwards to the earliest sample still inside the velocity window.
  let earliest: { y: number; t: number } | null = null;
  for (let i = samples.length - 2; i >= 0; i -= 1) {
    const sample = samples[i];
    if (!sample || !Number.isFinite(sample.y) || !Number.isFinite(sample.t)) continue;
    const age = latest.t - sample.t;
    if (age < 0) continue;
    if (age > windowMs) break;
    earliest = sample;
  }
  if (!earliest || earliest === latest) return 0;

  const dt = latest.t - earliest.t;
  if (dt <= 0) return 0;
  const velocity = ((latest.y - earliest.y) / dt) * 1000;
  return Number.isFinite(velocity) ? velocity : 0;
}
