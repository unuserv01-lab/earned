// Brier score for a single binary outcome.
// p = forecast probability of a hit, y = 1 if hit, 0 if miss.
// Golden values (blueprint §14): p=0.8,y=1 -> 0.04; p=0.55,y=1 -> 0.2025;
// p=0.7,y=1 -> 0.09; p=0.65,y=1 -> 0.1225.
export function brier(p: number, y: 0 | 1): number {
  return (p - y) ** 2;
}

// Brier skill score vs a constant reference predictor.
export function bss(bs: number, ref: number): number {
  if (ref === 0) return bs === 0 ? 0 : -Infinity;
  return 1 - bs / ref;
}
