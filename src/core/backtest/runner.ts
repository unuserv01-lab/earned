// Backtest runner (P2, plan §2f, blueprint §5.3/§9.1). Replays
// historical Done issues through the P1 `snapshot` to seed initial
// license evidence on a fresh site.
//
// Per issue, in resolved order: cutoff t = first-estimate-set time
// (or created + 1 min when the changelog lacks it); `snapshot(issue,
// t)`; the kNN estimator (P1) over issues resolved before t predicts
// (points, confidence); the naive baseline is the median of the last
// 50 closed finals before t; the row is saved as Forecast(mode:
// 'backtest', visibility: 'HIDDEN', status: 'RESOLVED') with hit/brier
// and its own naivePoints — so `computeEvidence` never throws on a
// backtest row. Backtest rows count toward ASSISTED (nTotal) but never
// toward nLive (enforced by `evaluateLicense`'s mode filter, not by
// this runner).
//
// Leakage discipline: the estimator never sees post-cutoff data —
// `snapshot` drops status/resolution/estimate fields and filters
// comments/attachments/links to created <= t, and the kNN history is
// built from per-item snapshots at the same t. An issue whose replay
// fails (bad snapshot, no history, no naive baseline) is SKIPPED and
// counted, never saved half-formed; the run continues with the next
// issue.
//
// Scope guard (plan §2f step 5): backfill is MANUAL/admin-triggered
// only. Nothing in this module runs on install or from the sweep.
import { defaultPolicy } from '../../config/policy.default';
import { isHit } from '../domain/fibonacci';
import { brier } from '../scoring/brier';
import { createKnnEstimator, type KnnHistoryItem } from '../estimators/knn';
import { naivePredict } from '../estimators/naiveMedian';
import { snapshot } from './snapshot';
import type { ForecastRow } from '../../adapters/storage/ledger';
import type { DataSource, HistoricalIssue } from '../../adapters/datasource/types';

export interface BacktestDeps {
  source: DataSource;
  save: (key: string, row: ForecastRow) => Promise<void>;
  agentLabel: string;
}

export interface BacktestResult {
  replayed: number;
  skipped: number;
  // P4c: every skipped issue with its reason, in replay order —
  // the Backtest tab shows this list, and the count must always equal
  // `skipped` (pinned by T-114).
  skippedIssues: Array<{ key: string; reason: string }>;
}

// First time the estimate field was set on this issue (earliest
// changelog item for the estimate field); created + 1 min when the
// changelog has no such item.
export function cutoffForIssue(issue: HistoricalIssue): number {
  const estimateSets = (issue.issue.changelog ?? [])
    .filter((c) => (c.fieldId ?? c.field) === issue.estimateFieldId)
    .map((c) => Date.parse(c.created))
    .filter((n) => !Number.isNaN(n));
  if (estimateSets.length > 0) return Math.min(...estimateSets);
  return issue.createdMs + 60_000;
}

// Text the kNN estimator reads from a snapshot. Mirrors
// `extractText` in src/core/estimators/knn.ts (same fields, same
// order) — keep in sync: history text and query text must be built
// from the same fields or similarity comparisons skew.
function snapshotText(snap: unknown): string {
  if (typeof snap === 'string') return snap;
  if (typeof snap === 'object' && snap !== null) {
    const s = snap as { fields?: Record<string, unknown> };
    const f = s.fields ?? (snap as Record<string, unknown>);
    const parts: string[] = [];
    const push = (v: unknown): void => {
      if (typeof v === 'string') parts.push(v);
      else if (Array.isArray(v)) v.forEach(push);
      else if (typeof v === 'object' && v !== null) {
        const o = v as Record<string, unknown>;
        if (typeof o.name === 'string') parts.push(o.name);
        if (typeof o.value === 'string') parts.push(o.value);
      }
    };
    push(f.summary);
    push(f.description);
    push(f.labels);
    push(f.components);
    push(f.issuetype);
    return parts.join(' ');
  }
  throw new Error('backtest: snapshot must be a string or an object with fields');
}

export async function runBacktest(deps: BacktestDeps): Promise<BacktestResult> {
  const { source, save, agentLabel } = deps;
  const scale = defaultPolicy.category.scale;
  const tolerance = defaultPolicy.category.tolerance;
  const lookback = defaultPolicy.naive.lookbackClosedIssues;
  const issues = [...(await source.listClosedIssues())].sort(
    (a, b) => a.resolvedAtMs - b.resolvedAtMs,
  );
  let replayed = 0;
  let skipped = 0;
  const skippedIssues: Array<{ key: string; reason: string }> = [];
  for (const issue of issues) {
    try {
      const finalPoints = issue.finalPoints;
      if (!Number.isFinite(finalPoints) || finalPoints <= 0) {
        skipped++;
        skippedIssues.push({ key: issue.key, reason: 'NO_FINAL_VALUE' });
        continue;
      }
      const t = cutoffForIssue(issue);
      // History: issues resolved strictly before the cutoff, in
      // resolved order (the last `lookback` feed the naive median).
      const earlier = issues.filter(
        (o) =>
          o !== issue &&
          o.resolvedAtMs < t &&
          Number.isFinite(o.finalPoints) &&
          o.finalPoints > 0,
      );
      if (earlier.length === 0) {
        skipped++;
        skippedIssues.push({ key: issue.key, reason: 'NO_HISTORY' });
        continue;
      }
      const naivePoints = naivePredict(
        earlier.slice(-lookback).map((o) => o.finalPoints),
        scale,
      );
      const history: KnnHistoryItem[] = [];
      for (const h of earlier) {
        const snap = snapshot(
          { ...h.issue, estimateFieldIds: [h.estimateFieldId] },
          new Date(t).toISOString(),
        );
        history.push({ key: h.key, text: snapshotText(snap), finalPoints: h.finalPoints });
      }
      const estimator = createKnnEstimator(history, { tolerance, scale });
      const snapTarget = snapshot(
        { ...issue.issue, estimateFieldIds: [issue.estimateFieldId] },
        new Date(t).toISOString(),
      );
      const { points, confidence } = await estimator.estimate(snapTarget);
      const hit = isHit(points, finalPoints, scale, tolerance);
      const row: ForecastRow = {
        agentLabel,
        issueKey: issue.key,
        points,
        confidence,
        status: 'RESOLVED',
        mode: 'backtest',
        visibility: 'HIDDEN',
        created: t,
        resolvedAt: issue.resolvedAtMs,
        outcome: { finalPoints, hit, brier: brier(confidence, hit ? 1 : 0) },
        naivePoints,
        rationale: 'backtest replay',
      };
      await save(`fc_${agentLabel}_${issue.key}_${t}`, row);
      replayed++;
    } catch (e) {
      const message = (e as Error).message;
      console.log(`backtest: skipped ${issue.key}: ${message}`);
      skipped++;
      skippedIssues.push({ key: issue.key, reason: message.slice(0, 200) });
    }
  }
  return { replayed, skipped, skippedIssues };
}
