// Historical-issue data sources for backfill/backtest (P2, plan §2f,
// blueprint §4.1/§9.1). A DataSource yields closed (Done) issues with
// final values; the runner replays them through the P1 snapshot. The
// runner never trusts post-cutoff data: every issue carries its own
// changelog so the cutoff is computed per issue.
import type { SnapshotIssue } from '../../core/backtest/snapshot';

export interface HistoricalIssue {
  key: string;
  // Full issue shape for snapshot(): fields + changelog + comments etc.
  issue: SnapshotIssue;
  // Final story-point value at resolution (from the estimate field).
  finalPoints: number;
  // Epoch ms of resolution (fields.resolutiondate).
  resolvedAtMs: number;
  // Epoch ms of creation (fields.created).
  createdMs: number;
  // Estimate field id (e.g. customfield_10016).
  estimateFieldId: string;
}

export interface DataSource {
  // Closed (Done) issues with final values, oldest-resolved first.
  listClosedIssues(): Promise<HistoricalIssue[]>;
}
