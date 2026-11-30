// Frozen Estimator interface (blueprint §2, §8.2). Implementations in P1/P3.
export interface Estimator {
  id: string;
  label: string;
  estimate(snapshot: unknown): Promise<{ points: number; confidence: number }>;
}
