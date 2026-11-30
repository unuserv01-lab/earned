// Expected Calibration Error — blueprint §3.4.
// ECE = Σ_bin (n_bin/n) · |acc_bin − conf_bin| over equal-width bins of
// stated confidence. Returns null for an empty set. The n ≥ 30 display
// gate (policy.evidence.eceMinN) is the caller's responsibility
// (computeEvidence applies it); this function only computes.
export function ece(
  items: ReadonlyArray<{ confidence: number; hit: boolean }>,
  bins = 10,
): number | null {
  if (items.length === 0) return null;
  if (!Number.isInteger(bins) || bins < 1) {
    throw new Error('ece: bins must be a positive integer');
  }
  for (const it of items) {
    if (typeof it.confidence !== 'number' || it.confidence < 0 || it.confidence > 1) {
      throw new Error(`ece: confidence must be in [0, 1], got ${it.confidence}`);
    }
  }
  let total = 0;
  for (let b = 0; b < bins; b++) {
    const inBin = items.filter((it) => {
      const bin = Math.min(Math.floor(it.confidence * bins), bins - 1);
      return bin === b;
    });
    if (inBin.length === 0) continue;
    const acc = inBin.filter((it) => it.hit).length / inBin.length;
    const conf = inBin.reduce((sum, it) => sum + it.confidence, 0) / inBin.length;
    total += (inBin.length / items.length) * Math.abs(acc - conf);
  }
  return total;
}
