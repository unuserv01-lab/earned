// Wilson score interval lower bound for a hit rate.
// phat = observed hit rate, n = sample size, z = z-score (default 1.64).
// Golden check (hand-verified): wilsonLower(0.7, 20, 1.64) ≈ 0.516745.
export function wilsonLower(phat: number, n: number, z = 1.64): number {
  if (n <= 0) return 0;
  const denom = 1 + (z * z) / n;
  const centre = phat + (z * z) / (2 * n);
  const margin = z * Math.sqrt((phat * (1 - phat) + (z * z) / (4 * n)) / n);
  return (centre - margin) / denom;
}
