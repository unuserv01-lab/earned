// Frozen domain types — blueprint §2 / §6. Pure TypeScript, no @forge/* imports.

export type Mode = 'shadow' | 'backtest' | 'live';
export type Visibility = 'HIDDEN' | 'VISIBLE';
export type ForecastStatus = 'PENDING' | 'RESOLVED' | 'VOID' | 'SUPERSEDED';
export type Level = 'SHADOW' | 'ASSISTED' | 'AUTONOMOUS';

export interface Agent {
  id: string;
  label: string;
  kind: 'rovo' | 'mcp' | 'programmatic' | 'human';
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
