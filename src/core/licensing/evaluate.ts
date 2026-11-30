// P1 stubs — frozen signatures (blueprint §2). Implemented in P1.
import type { GateDecision, License } from '../domain/types';

export interface EvaluateInput {
  current: License;
  resolved: unknown;
  policy: unknown;
  now: Date;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function evaluateLicense(input: EvaluateInput): License {
  throw new Error('evaluateLicense is a P1 stub (see blueprint §2)');
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function gate(forecast: unknown, license: License, proven: unknown): GateDecision {
  throw new Error('gate is a P1 stub (see blueprint §2)');
}
