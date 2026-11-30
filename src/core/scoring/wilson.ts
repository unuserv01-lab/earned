// Wilson score interval lower bound for a hit rate.
// phat = observed hit rate, n = sample size, z = z-score (default 1.64).
// Golden check (hand-verified): wilsonLower(0.7, 20, 1.64) ≈ 0.516745.
// Inputs are validated: a phat outside [0, 1] or a non-positive z would
// silently return a meaningless bound (review finding); n <= 0 returns 0
// (no evidence -> no lower bound), non-finite n is rejected.
export function wilsonLower(phat: number, n: number, z = 1.64): number {
  if (!Number.isFinite(n)) throw new Error('wilsonLower: n must be a finite number');
  if (typeof phat !== 'number' || !Number.isFinite(phat) || phat < 0 || phat > 1) {
    throw new Error('wilsonLower: phat must be in [0, 1]');
  }
  if (typeof z !== 'number' || !Number.isFinite(z) || z <= 0) {
    throw new Error('wilsonLower: z must be a positive finite number');
  }
  if (n <= 0) return 0;
  const denom = 1 + (z * z) / n;
  const centre = phat + (z * z) / (2 * n);
  const margin = z * Math.sqrt((phat * (1 - phat) + (z * z) / (4 * n)) / n);
  return (centre - margin) / denom;
}
