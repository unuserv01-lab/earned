// Spearman rank correlation — blueprint §3.7 (Reality Check rho).
// Pearson correlation of the ranks (average ranks for ties). Returns null
// when n < 2 or either side has no variance (correlation undefined).
export function spearman(xs: readonly number[], ys: readonly number[]): number | null {
  if (xs.length !== ys.length) {
    throw new Error('spearman: xs and ys must have equal length');
  }
  const n = xs.length;
  if (n < 2) return null;
  const rx = ranks(xs);
  const ry = ranks(ys);
  if (rx.every((r) => r === rx[0]) || ry.every((r) => r === ry[0])) return null;
  return pearson(rx, ry);
}

function ranks(values: readonly number[]): number[] {
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const out = new Array<number>(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) j++;
    const avg = (i + j) / 2 + 1; // 1-based average rank for the tied group
    for (let k = i; k <= j; k++) out[indexed[k].i] = avg;
    i = j + 1;
  }
  return out;
}

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  return sxy / Math.sqrt(sxx * syy);
}
