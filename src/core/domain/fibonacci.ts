// Fibonacci scale helpers — blueprint §3.1. Pure TypeScript.
// idx(v) snaps a value to the nearest scale step by log-distance;
// hit = agent and final estimates within `tolerance` steps.

export function idx(value: number, scale: readonly number[]): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`idx: value must be a positive finite number, got ${value}`);
  }
  if (scale.length === 0) {
    throw new Error('idx: scale must not be empty');
  }
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < scale.length; i++) {
    const d = Math.abs(Math.log(value) - Math.log(scale[i]));
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

export function snapToScale(value: number, scale: readonly number[]): number {
  return scale[idx(value, scale)];
}

export function isHit(
  agentEstimate: number,
  finalEstimate: number,
  scale: readonly number[],
  tolerance = 1,
): boolean {
  return Math.abs(idx(agentEstimate, scale) - idx(finalEstimate, scale)) <= tolerance;
}
