// P1 stub — frozen signature (blueprint §2). Implemented in P1.
// snapshot(issue, t): replay changelog backwards from current state, never
// leaking data newer than t (blueprint §5.3).
export function snapshot(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  issue: unknown,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  t: string,
): unknown {
  throw new Error('snapshot is a P1 stub (see blueprint §2)');
}
