// P1 stub — frozen signature (blueprint §2). Implemented in P1.
import type { OutcomeContract } from '../domain/types';

export function lockContract(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  cfg: unknown,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  now: Date,
): OutcomeContract {
  throw new Error('lockContract is a P1 stub (see blueprint §2)');
}
