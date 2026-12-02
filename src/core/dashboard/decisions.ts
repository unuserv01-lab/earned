// Pure gate-decision helpers shared by the data layer (data.ts) and
// the browser UI (render.ts).
//
// This module MUST stay free of runtime imports beyond domain types:
// render.ts runs in the browser bundle (esbuild, platform browser),
// and data.ts pulls in node-only code (evaluate.ts → node:crypto).
// Importing these helpers from data.ts would drag node:crypto into
// the browser bundle and break the build — which is exactly what
// happened when they lived in data.ts (P4b).
import type { GateDecision } from '../domain/types';

// A decision with HOLD or SHADOW_ONLY counts as pending/not-approved;
// ALLOW / REJECT as decided. The frontend uses this to split the
// Approvals tab.
export function isPendingDecision(decision: GateDecision): boolean {
  return decision.decision === 'HOLD' || decision.decision === 'SHADOW_ONLY';
}

// P4b: the latest decision per forecastId (by createdAt; ties break by
// id for determinism). A forecast approved after a HOLD must not keep
// showing as pending — the Approvals tab splits on the latest verdict
// per forecast, not on every recorded row. The full history stays in
// the store; this only decides what the tab shows as current.
export function latestDecisions(decisions: GateDecision[]): GateDecision[] {
  const byForecast = new Map<string, GateDecision>();
  for (const d of decisions) {
    const prev = byForecast.get(d.forecastId);
    if (
      prev === undefined ||
      d.createdAt > prev.createdAt ||
      (d.createdAt === prev.createdAt && d.id > prev.id)
    ) {
      byForecast.set(d.forecastId, d);
    }
  }
  return [...byForecast.values()];
}
