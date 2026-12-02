// P3 dashboard UI tests — T-85+.
// Rule (a): every fixture is shaped like the REAL payload, not a toy
// fake. The license row is copied from the real T-20-real live row
// (same values as tests/p3-dashboard-data.test.ts liveT20Row); the
// backtest numbers are the T-75 SAMPLE goldens. Renderers are pure
// (render.ts) — no DOM, no @forge/bridge in this file.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  ApprovalsData,
  BacktestData,
  LicensesData,
  RealityCheckData,
} from '../src/core/dashboard/data';
import type { GateDecision, License, LicenseEvent } from '../src/core/domain/types';
import {
  errorHtml,
  loadingHtml,
  renderApprovals,
  renderBacktest,
  renderLicenses,
  renderRealityCheck,
} from '../src/dashboard-ui/render';

// Live T-20-real row (verified 1 Dec 22:16): SHADOW, n=2, nLive=1,
// naiveHit=1, 'need 18 more', brier 0.0925, hitRate 1,
// lastDemotionAt key ABSENT (not null).
function liveT20Row(): License {
  return {
    agentId: 'earned-estimator',
    categoryId: 'story_point_estimation',
    level: 'SHADOW',
    n: 2,
    nLive: 1,
    hitRate: 1,
    wilsonLow: 0.292,
    brier: 0.0925,
    naiveHit: 1,
    updatedAt: '2026-12-01T15:15:29.000Z',
    reason: 'need 18 more',
  };
}

function mkEvent(over: Partial<LicenseEvent> & { id: string }): LicenseEvent {
  return {
    agentId: 'earned-estimator',
    categoryId: 'story_point_estimation',
    from: 'SHADOW',
    to: 'SHADOW',
    reason: 'need 18 more',
    evidence: { n: 2, nLive: 1 },
    createdAt: '2026-12-01T15:15:29.000Z',
    ...over,
  };
}

function mkDecision(over: Partial<GateDecision> & { id: string }): GateDecision {
  return {
    forecastId: 'fc_earned-estimator_TEST-1_1',
    decision: 'HOLD',
    reasons: ['LICENSE_LEVEL'],
    claimConfidence: 0.75,
    createdAt: '2026-12-01T15:15:29.000Z',
    ...over,
  };
}

// T-75 SAMPLE goldens: 6 hits of 8; naive 7 of 8.
function sampleBacktest(): BacktestData {
  return {
    result: {
      nTotal: 8,
      hitRate: 0.75,
      naiveHitRate: 0.875,
      brier: 0.1925625,
      wilsonLow: 0.4,
      bss: -0.027,
      ece: 0.1,
      replayed: 8,
      skipped: 0,
    },
    source: 'SAMPLE',
    // P4c: two real-shaped ticket rows + one skipped entry, so the
    // table and the skipped list are exercised (the full 8-row values
    // are pinned by T-111 in the data tests).
    tickets: [
      { issueKey: 'SAMPLE-2', points: 5, confidence: 0.99, finalPoints: 5, hit: true, brier: 0.0001, naivePoints: 5 },
      { issueKey: 'SAMPLE-3x', points: 5, confidence: 0.99, finalPoints: 13, hit: false, brier: 0.9801, naivePoints: 5 },
    ],
    skippedIssues: [{ key: 'SAMPLE-1', reason: 'NO_HISTORY' }],
    // Promotion demo payload (real values from the T-128 replay):
    // 24 resolved SAMPLE rows, license ASSISTED / PROMOTION_ASSISTED.
    promotion: {
      result: {
        nTotal: 24,
        hitRate: 17 / 24,
        naiveHitRate: 7 / 24,
        brier: 0.145612963,
        wilsonLow: 0.541529912,
        bss: 0.295184314,
        ece: 0.203055556,
        replayed: 24,
        skipped: 1,
      },
      tickets: [
        { issueKey: 'SAMPLE-P-C2', points: 3, confidence: 0.99, finalPoints: 8, hit: false, brier: 0.9801, naivePoints: 3 },
        { issueKey: 'SAMPLE-P-A10', points: 3, confidence: 0.6, finalPoints: 3, hit: true, brier: 0.16, naivePoints: 8 },
      ],
      skippedIssues: [{ key: 'SAMPLE-P-A1', reason: 'NO_HISTORY' }],
      gates: [
        { label: 'Resolved SAMPLE forecasts (n)', value: '24', needs: '≥ 20', pass: true },
        { label: 'Wilson low vs naive hit rate', value: '0.542 vs 0.292', needs: 'Wilson low ≥ naive', pass: true },
        { label: 'Brier skill score (BSS)', value: '0.295', needs: '≥ 0', pass: true },
      ],
      license: {
        agentId: 'earned-estimator',
        categoryId: 'story_point_estimation',
        level: 'ASSISTED',
        n: 24,
        nLive: 0,
        hitRate: 17 / 24,
        wilsonLow: 0.541529912,
        brier: 0.145612963,
        bss: 0.295184314,
        naiveHit: 7 / 24,
        updatedAt: '2026-12-02T00:00:00.000Z',
        reason: 'PROMOTION_ASSISTED',
      },
    },
  };
}

describe('Licenses tab (T-85, T-86, T-90)', () => {
  it('T-85: live T-20-real row renders reason + updatedAt, demotion is "—"', () => {
    const html = renderLicenses({ licenses: [liveT20Row()], events: [mkEvent({ id: 'le_1' })] });
    expect(html).toContain('earned-estimator');
    expect(html).toContain('SHADOW');
    expect(html).toContain('need 18 more');
    expect(html).toContain('2026-12-01 15:15');
    // Last demotion and Updated are separate columns (2 Dec 2026:
    // the merged "Last demotion · Updated" header crowded both values
    // into one cell).
    expect(html).toContain('<th scope="col">Last demotion</th>');
    expect(html).toContain('<th scope="col">Updated</th>');
    expect(html).toContain('<td>—</td>');
    expect(html).toContain('<td>2026-12-01 15:15</td>');
    expect(html).not.toContain('Last demotion · Updated');
    expect(html).not.toContain('null');
    expect(html).not.toContain('undefined');
    // Event history below the table, with evidence.
    expect(html).toContain('License events');
    expect(html).toContain('n=2, nLive=1');
  });

  it('T-86: a license WITH lastDemotionAt renders the demotion date', () => {
    const row = { ...liveT20Row(), lastDemotionAt: '2026-11-20T09:30:00.000Z' };
    const html = renderLicenses({ licenses: [row], events: [] });
    expect(html).toContain('<td>2026-11-20 09:30</td>');
    expect(html).toContain('<td>2026-12-01 15:15</td>');
    expect(html).not.toContain('<td>—</td>');
  });

  it('T-85b: empty licenses renders the empty state, not a blank tab', () => {
    const html = renderLicenses({ licenses: [], events: [] });
    expect(html).toContain('No licenses yet');
    expect(html).toContain('No license events yet.');
  });

  it('T-90: S4 bug #2 regression — a Jira statusCategory key never reaches rendering', () => {
    const base: LicensesData = { licenses: [liveT20Row()], events: [mkEvent({ id: 'le_1' })] };
    // A Jira-shaped payload leaking a display-name status must change
    // nothing: renderers take only resolver payloads.
    const polluted = {
      licenses: [{ ...liveT20Row(), statusCategory: 'Done', status: { name: 'Done' } }],
      events: [mkEvent({ id: 'le_1' })],
    } as unknown as LicensesData;
    expect(renderLicenses(polluted)).toBe(renderLicenses(base));
    const html = renderLicenses(base);
    expect(html).not.toContain('statusCategory');
    expect(html).not.toContain('Done');
    // Same guarantee on the other tabs.
    expect(renderBacktest(sampleBacktest())).not.toContain('statusCategory');
    expect(renderApprovals({ decisions: [], events: [] })).not.toContain('statusCategory');
    expect(
      renderRealityCheck({ enabled: true, spearman: null, n: 0, note: 'No resolved live forecasts yet.' }),
    ).not.toContain('statusCategory');
  });

  it('T-92: Licenses table never truncates and never splits a value mid-word (2 Dec 2026 re-captures)', () => {
    // v2.13.0 shipped table-layout: fixed + nowrap + ellipsis on
    // .lic-table: the re-capture showed "earned...", "SHADC",
    // "0....", "2026-12..." — values unreadable. v2.14.0 let cells
    // wrap instead, but at the 816px re-capture width auto layout
    // crushed columns below their content width and split values
    // mid-word ("earned-estimator", "story_point_estimation",
    // "SHADOW" -> "SHAD OW", "0.0925" -> "0.09 25" — reproduced
    // headless, /tmp/lic-check2/current-816.json).
    // UPDATED 2 Dec 2026 (mid-word fix round): headers AND cells
    // are nowrap, scoped to .lic-table--main only — a cell's
    // min-content is now its whole unbroken value, so the table
    // grows past the pane and scrolls inside .lic-table-wrap
    // instead of squeezing. The scoped overflow-wrap:anywhere rule
    // is gone (the shared .lic-table rule still wraps the events
    // and per-ticket tables, which have long prose and no scroll
    // wrapper). Still forbidden: ellipsis truncation, fixed layout.
    // Level min-width 84px: badge 62px + 16px cell padding = 78px,
    // natural td 82px measured headless at 1280px viewport.
    const css = readFileSync(join(process.cwd(), 'static/dashboard/style.css'), 'utf8');
    expect(css).toContain('.lic-table--main');
    expect(css).toContain('.lic-table-wrap');
    expect(css).toContain('overflow-x: auto');
    expect(css).toMatch(/\.lic-table--main th \{ white-space: nowrap; \}/);
    expect(css).toMatch(/\.lic-table--main td \{ white-space: nowrap; \}/);
    expect(css).not.toContain('text-overflow: ellipsis');
    expect(css).not.toContain('table-layout: fixed');
    expect(css).not.toContain('.lic-table--main th, .lic-table--main td { overflow-wrap: anywhere; }');
    expect(css).toContain('min-width: 84px');
    // The main table renders inside the scroll wrapper, and the
    // Level column carries the min-width class (SHADOW on one line).
    const html = renderLicenses({ licenses: [liveT20Row()], events: [] });
    expect(html).toContain('<div class="lic-table-wrap">');
    expect(html).toContain('<th scope="col" class="col-level">Level</th>');
    expect(html).toContain('<td class="col-level">');
  });

  it('T-125: tagline appears only in the shell header, never in tab renders', () => {
    // 2 Dec 2026 (Tuan's 10:31 review): "Every agent starts in
    // SHADOW..." showed 2-3x per screen. It lives in index.html
    // only; tab renders must not repeat it.
    const tagline = 'Every agent starts in SHADOW';
    expect(renderLicenses({ licenses: [liveT20Row()], events: [] })).not.toContain(tagline);
    expect(renderBacktest(sampleBacktest())).not.toContain(tagline);
    expect(renderApprovals({ decisions: [], events: [] })).not.toContain(tagline);
    expect(
      renderRealityCheck({ enabled: true, spearman: null, n: 0, note: 'No resolved live forecasts yet.' }),
    ).not.toContain(tagline);
    const shell = readFileSync(join(process.cwd(), 'static/dashboard/index.html'), 'utf8');
    expect(shell.split(tagline).length - 1).toBe(1);
  });
});

describe('Backtest tab (T-87)', () => {
  it('T-87: SAMPLE banner is present with the exact copy', () => {
    const html = renderBacktest(sampleBacktest());
    expect(html).toContain(
      'These numbers come from the SAMPLE fixture — not live data. Treat them as a shape, not a signal.',
    );
    expect(html).toContain('SAMPLE fixture.');
    // Metric cards.
    expect(html).toContain('Brier');
    expect(html).toContain('0.193');
    expect(html).toContain('Hit rate');
    expect(html).toContain('75.0%');
    expect(html).toContain('vs naive 87.5%');
  });

  it('T-115: per-ticket table renders the payload rows and the skipped list — no fabricated rows', () => {
    const html = renderBacktest(sampleBacktest());
    expect(html).toContain('Per-ticket rows');
    expect(html).toContain('SAMPLE-2');
    expect(html).toContain('SAMPLE-3x');
    expect(html).toContain('Miss');
    expect(html).toContain('0.9801');
    expect(html).toContain('Skipped');
    expect(html).toContain('SAMPLE-1 — NO_HISTORY');
    expect(html).not.toContain('aggregate metrics only');
    expect(html).not.toMatch(/TD-\d|PROJ-\d/);
  });

  it('T-126: Backtest states the hit definition next to the per-ticket table', () => {
    // Definition verified against the code: isHit() in
    // src/core/domain/fibonacci.ts (tolerance default 1) with the
    // default policy tolerance: 1 (src/config/policy.default.ts).
    const html = renderBacktest(sampleBacktest());
    expect(html).toContain('Hit = within 1 step on the Fibonacci scale of the final value.');
  });

  it('T-131: promotion demo renders SAMPLE/simulated labels, the gate table, and the would-be license — never live data', () => {
    const html = renderBacktest(sampleBacktest());
    expect(html).toContain('Promotion demo — SHADOW → ASSISTED (SAMPLE, simulated)');
    expect(html).toContain('simulated demonstration — not live data, not a real license change');
    expect(html).toContain('0.542 vs 0.292');
    expect(html).toContain('0.295');
    expect(html).toContain('✓ Pass');
    expect(html).toContain('PROMOTION_ASSISTED');
    expect(html).toContain('Promoted to ASSISTED');
    expect(html).toContain('Would-be license:');
    // The demo never presents its numbers as live evidence: every
    // "live data" in the tab is inside a "not live data" denial.
    expect(html).not.toMatch(/(?<!not )live data/);
    expect(html).not.toContain('Live license');
  });

  it('T-132: promotion per-ticket rows render inside a details block with the SAMPLE skipped entry', () => {
    const html = renderBacktest(sampleBacktest());
    expect(html).toContain('Per-ticket rows (2, SAMPLE)');
    expect(html).toContain('SAMPLE-P-C2');
    expect(html).toContain('SAMPLE-P-A10');
    expect(html).toContain('SAMPLE-P-A1 — NO_HISTORY');
  });
});

describe('Approvals tab (T-88)', () => {
  it('T-88: empty decisions show the honest empty copy (gate writer exists since P4a)', () => {
    const html = renderApprovals({ decisions: [], events: [] });
    expect(html).toContain('No approvals or license events yet.');
    expect(html).not.toContain('gate writer');
  });

  it('T-88b: pending vs decided split, claim vs proven, reasons shown', () => {
    const data: ApprovalsData = {
      decisions: [
        mkDecision({ id: 'gd-hold', decision: 'HOLD', reasons: ['LICENSE_LEVEL'], claimConfidence: 0.75, provenHitRate: 0.5 }),
        mkDecision({ id: 'gd-allow', decision: 'ALLOW', forecastId: 'fc_earned-estimator_TEST-2_2', reasons: [], claimConfidence: 0.9, provenHitRate: 0.85 }),
      ],
      events: [mkEvent({ id: 'le_1' })],
    };
    const html = renderApprovals(data);
    expect(html).toContain('Pending decisions <span class="apv__count">(1)</span>');
    expect(html).toContain('Decided <span class="apv__count">(1)</span>');
    expect(html).toContain('LICENSE_LEVEL');
    expect(html).toContain('0.75');
    expect(html).toContain('0.50');
    expect(html).toContain('-0.25');
    expect(html).toContain('License events');
  });

  it('T-110: pending cards carry Approve/Reject buttons; decided cards carry none; a HOLD superseded by an ALLOW no longer shows as pending', () => {
    const data: ApprovalsData = {
      decisions: [
        mkDecision({ id: 'gd-hold', decision: 'HOLD', reasons: ['LICENSE_LEVEL'], claimConfidence: 0.75, provenHitRate: 0.5 }),
        mkDecision({
          id: 'gd-hold-2',
          decision: 'HOLD',
          forecastId: 'fc_earned-estimator_TEST-3_3',
          reasons: ['LICENSE_LEVEL'],
          claimConfidence: 0.8,
          provenHitRate: 0.6,
          createdAt: '2026-12-01T00:00:00.000Z',
        }),
        mkDecision({
          id: 'gd-allow-2',
          decision: 'ALLOW',
          forecastId: 'fc_earned-estimator_TEST-3_3',
          reasons: ['LICENSE_LEVEL', 'HUMAN_APPROVAL'],
          claimConfidence: 0.8,
          provenHitRate: 0.6,
          createdAt: '2026-12-01T01:00:00.000Z',
        }),
      ],
      events: [],
    };
    const html = renderApprovals(data);
    expect(html).toContain('Pending decisions <span class="apv__count">(1)</span>');
    expect(html).toContain('Decided <span class="apv__count">(1)</span>');
    expect(html).toContain('data-decision-id="gd-hold"');
    expect(html).toContain('data-approve="true"');
    expect(html).toContain('data-approve="false"');
    expect(html).toContain('>Approve<');
    expect(html).toContain('>Reject<');
    // The superseded HOLD and the ALLOW carry no buttons.
    expect(html).not.toContain('data-decision-id="gd-hold-2"');
    expect(html).not.toContain('data-decision-id="gd-allow-2"');
  });
});

describe('Reality Check tab (T-89, T-91)', () => {
  it('T-89: spearman null shows the null state, never a fabricated number', () => {
    const data: RealityCheckData = {
      enabled: true,
      spearman: null,
      n: 2,
      note: 'Resolved live forecasts exist (n=2), but points or final values show no variation, so the correlation is undefined.',
    };
    const html = renderRealityCheck(data);
    expect(html).toContain('—');
    expect(html).toContain(data.note);
    // Label first, then value: "Spearman (provisional): —" (2 Dec 2026
    // styling review — the old "— Spearman (provisional)" read as a
    // bare dash followed by a label).
    expect(html).toContain('Spearman (provisional):');
    expect(html.indexOf('Spearman (provisional):')).toBeLessThan(html.indexOf('—</span>'));
    // Weak-signal note: n < 10.
    expect(html).toContain('Weak signal — fewer than 10 resolved points.');
  });

  it('T-91: n >= 2 shows Spearman; n >= 10 drops the weak-signal note', () => {
    const html = renderRealityCheck({
      enabled: true,
      spearman: 0.8,
      n: 12,
      note: 'Spearman rank correlation between agent points and final values over 12 resolved live forecasts.',
    });
    expect(html).toContain('+0.80');
    expect(html).toContain('Spearman rank correlation:');
    expect(html).toContain('Based on <strong>12</strong> resolved forecasts.');
    expect(html).not.toContain('Weak signal');
  });

  it('T-91b: disabled policy renders the disabled state', () => {
    const html = renderRealityCheck({ enabled: false, spearman: null, n: 0, note: '' });
    expect(html).toContain('Reality check is off');
    expect(html).toContain('reality.enabled = false');
  });

  it('T-91c: n = 0 renders the empty state', () => {
    const html = renderRealityCheck({
      enabled: true,
      spearman: null,
      n: 0,
      note: 'No resolved live forecasts yet, so the correlation cannot be computed.',
    });
    expect(html).toContain('No forecasts have resolved yet. Nothing to score.');
  });
});

describe('loading / error states (T-92)', () => {
  it('T-92: loading and error states carry the message, never a blank tab', () => {
    expect(loadingHtml('Licenses')).toContain('Loading Licenses…');
    const err = errorHtml('Licenses', 'Resolver call failed: boom');
    expect(err).toContain('Couldn’t load Licenses: Resolver call failed: boom');
    expect(err).not.toContain('<script');
  });
});
