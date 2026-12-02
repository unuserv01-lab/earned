// Frozen domain types — blueprint §2 / §6. Pure TypeScript, no @forge/* imports.

export type Mode = 'shadow' | 'backtest' | 'live';
export type Visibility = 'HIDDEN' | 'VISIBLE';
export type ForecastStatus = 'PENDING' | 'RESOLVED' | 'VOID' | 'SUPERSEDED';
export type Level = 'SHADOW' | 'ASSISTED' | 'AUTONOMOUS';

// Reason for a License row: the branch of evaluateLicense that produced it
// (blueprint §7 literals) plus the cooldown literal ratified by R-P1-1
// (D-OPEN-5). The NEE deficit is `need ${number} more`. nextLicense takes
// this union, so a typo literal is a compile error (brief §2 condition 1).
// The stored License.reason field stays `string` for forward-compat.
export type Reason =
  | 'DEMOTION_BRIER'
  | 'PROMOTION_ASSISTED'
  | 'PROMOTION_AUTONOMOUS'
  | 'NO_CHANGE'
  | 'COOLDOWN_14D'
  | `need ${number} more`;

export interface Agent {
  id: string;
  label: string;
  // P5: 'mcp' removed with the rovo:mcp module (S6 CUT) — no MCP tool
  // ever created a forecast (the only MCP tool was read-only
  // earned-get-license), so the kind could never occur.
  kind: 'rovo' | 'programmatic' | 'human';
  accountId?: string;
}

export interface Forecast {
  id: string;
  agentId: string;
  agentLabel: string;
  issueKey: string;
  categoryId: string;
  points: number;
  confidence: number;
  rationale?: string;
  mode: Mode;
  visibility: Visibility;
  status: ForecastStatus;
  createdAt: string;
  contractHash: string;
}

export interface OutcomeContract {
  forecastId: string;
  categoryId: string;
  scale: number[];
  tolerance: number;
  createdAt: string;
  hash: string;
}

export interface HumanReference {
  issueKey: string;
  finalPoints: number;
  resolvedAt: string;
}

export interface License {
  agentId: string;
  categoryId: string;
  level: Level;
  n: number;
  nLive: number;
  hitRate?: number;
  wilsonLow?: number;
  brier?: number;
  bss?: number;
  naiveHit?: number;
  updatedAt: string;
  /** ISO 8601 UTC timestamp of the most recent demotion (level decrease).
      Absent (undefined) when the agent has never been demoted. Read by
      evaluateLicense to enforce the §3.6 14-day rule. */
  lastDemotionAt?: string;
  /** Denormalised copy of the latest LicenseEvent.reason. Source of truth
      is the event log; this copy is written by nextLicense from the branch
      taken (§1.4) and by the P2 writer together with the event (§2.2). */
  reason?: string;
}

export interface LicenseEvent {
  id: string;
  agentId: string;
  categoryId: string;
  from: Level;
  to: Level;
  reason: string;
  evidence: Record<string, number>;
  createdAt: string;
}

export type GateDecisionValue = 'ALLOW' | 'HOLD' | 'SHADOW_ONLY' | 'REJECT';

export interface GateDecision {
  id: string;
  forecastId: string;
  decision: GateDecisionValue;
  reasons: string[];
  claimConfidence: number;
  provenHitRate?: number;
  createdAt: string;
}
