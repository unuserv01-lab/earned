// Naive baseline — blueprint §3.5 / §8.2. The naive predictor is the
// median of the final values of the last N closed issues; it is the
// licence gate's comparator (K1) and the "control" backtest participant.
// The median is snapped to the scale: the naive predictor always predicts
// a value on the scale.
import { snapToScale } from '../domain/fibonacci';

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function naivePredict(historyFinals: readonly number[], scale: readonly number[]): number {
  const m = median(historyFinals);
  if (m === null) throw new Error('naivePredict: empty history');
  return snapToScale(m, scale);
}
