// P3 dashboard renderers — PURE functions returning HTML strings.
//
// These take ONLY the resolver payloads (LicensesData / BacktestData /
// ApprovalsData / RealityCheckData from src/core/dashboard/data.ts).
// They never read a Jira payload: there is no statusCategory, no
// display-name status, no issue object anywhere in this file (S4 bug #2
// lesson — the UI must not re-derive anything from Jira statuses).
// Vitest exercises them in node with NO DOM; only main.ts touches
// document / @forge/bridge.
//
// Copy follows the Lebrel drafts in docs/p3-ui-drafts/ with two
// deliberate deviations, both recorded in docs/p3-build-log.md:
// - Licenses: an absent lastDemotionAt renders as "—" (task rule), not
//   the draft's "never demoted".
// - Backtest: since P4c the getBacktest payload carries per-ticket rows
//   + the skipped list, so the tab renders a real table (before P4c it
//   showed an honest note instead of a fabricated table).
import {
  type ApprovalsData,
  type BacktestData,
  type LicensesData,
  type PromotionDemo,
  type RealityCheckData,
} from '../core/dashboard/data';
import { isPendingDecision, latestDecisions } from '../core/dashboard/decisions';
import type { GateDecision, License, LicenseEvent } from '../core/domain/types';

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Finite number to fixed decimals, otherwise "—". Never "null"/"NaN". */
export function fmtNum(v: number | undefined | null, digits = 3): string {
  return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '—';
}

export function fmtPct(v: number | undefined | null): string {
  return typeof v === 'number' && Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : '—';
}

/** UTC "2026-12-01 15:15" — deterministic across locales, testable. */
export function fmtDate(iso: string | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toISOString().replace('T', ' ').slice(0, 16);
}

export function fmtSpearman(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return '—';
  return (v >= 0 ? '+' : '') + v.toFixed(2);
}

const REASON_COPY: Record<string, string> = {
  COOLDOWN_14D: 'In 14-day cooldown',
  DEMOTION_BRIER: 'Demoted — Brier too high',
  PROMOTION_ASSISTED: 'Promoted to ASSISTED',
  PROMOTION_AUTONOMOUS: 'Promoted to AUTONOMOUS',
  NO_CHANGE: 'No change',
};

/** 'need 18 more' renders as-is; known codes get plain-English copy. */
export function reasonText(r: string | undefined): string {
  if (!r) return '—';
  if (r.startsWith('need ')) return r;
  return REASON_COPY[r] ?? r;
}

function evidenceText(ev: Record<string, number>): string {
  const parts = Object.keys(ev)
    .sort()
    .map((k) => `${k}=${ev[k]}`);
  return parts.length ? parts.join(', ') : '—';
}

export function loadingHtml(label: string): string {
  return `<p class="state">Loading ${escapeHtml(label)}…</p>`;
}

export function errorHtml(label: string, message: string): string {
  return `<div class="state state--error" role="alert">Couldn’t load ${escapeHtml(label)}: ${escapeHtml(message)}</div>`;
}

// ---------------------------------------------------------------- Licenses

function licenseRow(l: License): string {
  // updatedAt is ALWAYS shown; an absent lastDemotionAt is "—".
  const demotion = l.lastDemotionAt ? fmtDate(l.lastDemotionAt) : '—';
  return `<tr>
      <td>${escapeHtml(l.agentId)}</td>
      <td>${escapeHtml(l.categoryId)}</td>
      <td class="col-level"><span class="badge ${escapeHtml(l.level)}">${escapeHtml(l.level)}</span></td>
      <td class="num">${l.n}</td>
      <td class="num">${l.nLive}</td>
      <td class="num">${fmtNum(l.hitRate, 2)}</td>
      <td class="num">${fmtNum(l.wilsonLow)}</td>
      <td class="num">${fmtNum(l.brier, 4)}</td>
      <td class="num">${fmtNum(l.bss)}</td>
      <td class="reason" title="${escapeHtml(l.reason ?? '')}">${escapeHtml(reasonText(l.reason))}</td>
      <td>${demotion}</td><td>${fmtDate(l.updatedAt)}</td>
    </tr>`;
}

function licenseEventRow(e: LicenseEvent): string {
  return `<tr>
      <td>${fmtDate(e.createdAt)}</td>
      <td>${escapeHtml(e.agentId)}</td>
      <td><span class="badge ${escapeHtml(e.from)}">${escapeHtml(e.from)}</span> → <span class="badge ${escapeHtml(e.to)}">${escapeHtml(e.to)}</span></td>
      <td class="reason" title="${escapeHtml(e.reason)}">${escapeHtml(reasonText(e.reason))}</td>
      <td class="muted">${escapeHtml(evidenceText(e.evidence))}</td>
    </tr>`;
}

export function renderLicenses(data: LicensesData): string {
  const table =
    data.licenses.length === 0
      ? `<p class="lic-empty">No licenses yet. Agents appear here once they start in SHADOW.</p>`
      : `<div class="lic-table-wrap"><table class="lic-table lic-table--main">
      <thead><tr>
        <th scope="col">Agent</th><th scope="col">Category</th><th scope="col" class="col-level">Level</th>
        <th scope="col" class="num">n</th><th scope="col" class="num">n live</th>
        <th scope="col" class="num">Hit rate</th><th scope="col" class="num">Wilson low</th>
        <th scope="col" class="num">Brier</th><th scope="col" class="num">BSS</th>
        <th scope="col">Reason</th><th scope="col">Last demotion</th><th scope="col">Updated</th>
      </tr></thead>
      <tbody>${data.licenses.map(licenseRow).join('')}</tbody>
    </table></div>`;
  const events =
    data.events.length === 0
      ? `<p class="lic-empty">No license events yet.</p>`
      : `<table class="lic-table">
      <thead><tr>
        <th scope="col">When</th><th scope="col">Agent</th><th scope="col">From → To</th>
        <th scope="col">Reason</th><th scope="col">Evidence</th>
      </tr></thead>
      <tbody>${data.events.map(licenseEventRow).join('')}</tbody>
    </table>`;
  return `<section class="lic-tab" aria-labelledby="lic-h">
    <header class="lic-head"><h2 id="lic-h">Licenses</h2>
    <p class="lic-lede">One row per agent: its level, its record, and what it still needs.</p></header>
    ${table}
    <section class="lic-events" aria-labelledby="ev-h"><h3 id="ev-h">License events</h3>
    <p class="lic-sub">Every promotion, demotion, and hold, in order.</p>
    ${events}</section>
    <p class="lic-foot">Wilson low is the lower 95% bound on hit rate. Brier scores calibration (lower is better); BSS compares it to the naive base rate. “need N more” means the row is short of the sample gate for its next level.</p>
  </section>`;
}

// ---------------------------------------------------------------- Backtest

function metricCard(label: string, value: string, hint: string): string {
  return `<div class="card"><p class="card__label">${escapeHtml(label)}</p><p class="card__value">${escapeHtml(value)}</p><p class="card__hint">${escapeHtml(hint)}</p></div>`;
}

export function renderBacktest(data: BacktestData): string {
  const r = data.result;
  // P4c: the per-ticket table renders the payload's own rows (never
  // fabricated) plus the skipped list with reasons.
  const ticketRows = data.tickets
    .map(
      (t) =>
        `<tr><td>${escapeHtml(t.issueKey)}</td><td class="num">${t.points}</td><td class="num">${t.confidence.toFixed(2)}</td><td class="num">${t.finalPoints}</td><td>${t.hit ? 'Hit' : 'Miss'}</td><td class="num">${t.brier.toFixed(4)}</td><td class="num">${t.naivePoints === undefined ? '—' : t.naivePoints}</td></tr>`,
    )
    .join('');
  const skipped =
    data.skippedIssues.length === 0
      ? ''
      : `<h3>Skipped</h3><ul class="bt-skipped">${data.skippedIssues
          .map((s) => `<li>${escapeHtml(s.key)} — ${escapeHtml(s.reason)}</li>`)
          .join('')}</ul>`;
  return `<section class="tab-pane" aria-labelledby="bt-h">
    <header class="pane-header"><h2 id="bt-h">Backtest</h2>
    <p class="pane-sub">Historical replay of agent points against resolved outcomes.</p></header>
    <div class="banner banner--sample" role="status"><strong>SAMPLE fixture.</strong> These numbers come from the SAMPLE fixture — not live data. Treat them as a shape, not a signal.</div>
    <div class="metric-grid">
      ${metricCard('Brier', fmtNum(r.brier), 'Lower is better')}
      ${metricCard('Wilson low', fmtNum(r.wilsonLow), 'Lower bound, 95%')}
      ${metricCard('BSS', fmtNum(r.bss), '> 0 beats naive')}
      ${metricCard('ECE', fmtNum(r.ece), 'Calibration error')}
      ${metricCard('Hit rate', fmtPct(r.hitRate), `vs naive ${fmtPct(r.naiveHitRate)}`)}
    </div>
    <p class="bt-counts">Replayed ${r.replayed} forecasts over ${r.nTotal} resolved rows (${r.skipped} skipped).</p>
    <h3>Per-ticket rows</h3>
    <p class="bt-counts">Hit = within 1 step on the Fibonacci scale of the final value.</p>
    <table class="lic-table">
      <thead><tr><th>Ticket</th><th>Points</th><th>Confidence</th><th>Final</th><th>Hit</th><th>Brier</th><th>Naive</th></tr></thead>
      <tbody>${ticketRows}</tbody>
    </table>
    ${skipped}
    ${renderPromotionDemo(data.promotion)}
    <p class="footnote">Source: SAMPLE fixture. Brier and BSS are proper scores; lower Brier is better, positive BSS beats the naive baseline.</p>
  </section>`;
}

// Promotion demo (stage 1, 2 Dec 2026) — a second SAMPLE fixture
// replayed through the same estimator. The gate table and the
// would-be license come from the payload (evaluateLicense's real
// verdict); the render only formats them. Every label says SAMPLE /
// simulated: this is a demonstration, never live data, never a real
// license change, and it never touches the Licenses tab.
function renderPromotionDemo(p: PromotionDemo): string {
  const r = p.result;
  const gateRows = p.gates
    .map(
      (g) =>
        `<tr><td>${escapeHtml(g.label)}</td><td class="num">${escapeHtml(g.value)}</td><td class="num">${escapeHtml(g.needs)}</td><td>${g.pass ? '✓ Pass' : '✗ Fail'}</td></tr>`,
    )
    .join('');
  const ticketRows = p.tickets
    .map(
      (t) =>
        `<tr><td>${escapeHtml(t.issueKey)}</td><td class="num">${t.points}</td><td class="num">${t.confidence.toFixed(2)}</td><td class="num">${t.finalPoints}</td><td>${t.hit ? 'Hit' : 'Miss'}</td><td class="num">${t.brier.toFixed(4)}</td><td class="num">${t.naivePoints === undefined ? '—' : t.naivePoints}</td></tr>`,
    )
    .join('');
  const skipped =
    p.skippedIssues.length === 0
      ? ''
      : `<p class="bt-counts">Skipped: ${p.skippedIssues
          .map((s) => `${escapeHtml(s.key)} — ${escapeHtml(s.reason)}`)
          .join(', ')}.</p>`;
  return `<section class="promo" aria-labelledby="promo-h">
    <h3 id="promo-h">Promotion demo — SHADOW → ASSISTED (SAMPLE, simulated)</h3>
    <p class="promo-sub">A second SAMPLE fixture — 25 simulated tickets in three interleaved regimes (finals 3 / 8 / 21) — replayed through the same kNN estimator. If these ${r.nTotal} resolved SAMPLE forecasts were the agent's record, <code>evaluateLicense</code> would promote the agent from SHADOW to ASSISTED. This is a simulated demonstration — not live data, not a real license change, and it never touches the Licenses tab.</p>
    <table class="lic-table">
      <thead><tr><th>Gate check</th><th>Value</th><th>Needs</th><th>Result</th></tr></thead>
      <tbody>${gateRows}</tbody>
    </table>
    <p class="promo-outcome">Would-be license: <span class="badge SHADOW">SHADOW</span> → <span class="badge ${escapeHtml(p.license.level)}">${escapeHtml(p.license.level)}</span> — ${escapeHtml(reasonText(p.license.reason))} (${escapeHtml(p.license.reason ?? '')}). Hit rate ${fmtPct(r.hitRate)} over ${r.nTotal} resolved SAMPLE rows (${r.skipped} skipped).</p>
    <details class="promo-tickets"><summary>Per-ticket rows (${p.tickets.length}, SAMPLE)</summary>
    <table class="lic-table">
      <thead><tr><th>Ticket</th><th>Points</th><th>Confidence</th><th>Final</th><th>Hit</th><th>Brier</th><th>Naive</th></tr></thead>
      <tbody>${ticketRows}</tbody>
    </table>${skipped}</details>
  </section>`;
}

// ---------------------------------------------------------------- Approvals

function decisionCard(d: GateDecision, pending: boolean): string {
  const gap =
    typeof d.provenHitRate === 'number'
      ? (d.provenHitRate - d.claimConfidence >= 0 ? '+' : '') +
        (d.provenHitRate - d.claimConfidence).toFixed(2)
      : '—';
  const reasons =
    d.reasons.length === 0
      ? `<li>No reasons recorded.</li>`
      : d.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('');
  // P4b: pending cards carry Approve / Reject buttons (wired in
  // main.ts to the decideApproval resolver). Decided cards carry none.
  const actions = pending
    ? `<div class="card__actions">
        <button type="button" class="btn--approve" data-decision-id="${escapeHtml(d.id)}" data-approve="true">Approve</button>
        <button type="button" class="btn--reject" data-decision-id="${escapeHtml(d.id)}" data-approve="false">Reject</button>
      </div>`
    : '';
  return `<li class="card">
      <div class="card__top"><div class="card__forecast">
        <span class="card__agent">${escapeHtml(d.forecastId)}</span>
      </div><span class="badge badge--${escapeHtml(d.decision.toLowerCase().replace('_only', ''))}">${escapeHtml(d.decision)}</span></div>
      <ul class="card__reasons">${reasons}</ul>
      <dl class="card__metrics">
        <div class="metric"><dt>Claimed confidence</dt><dd class="metric__val">${d.claimConfidence.toFixed(2)}</dd></div>
        <div class="metric metric--proven"><dt>Proven hit rate</dt><dd class="metric__val">${fmtNum(d.provenHitRate, 2)}</dd></div>
        <div class="metric metric--delta"><dt>Gap</dt><dd class="metric__val">${gap}</dd></div>
      </dl>
      ${actions}
      <time class="card__ts" datetime="${escapeHtml(d.createdAt)}">${fmtDate(d.createdAt)} UTC</time>
    </li>`;
}

function approvalEventItem(e: LicenseEvent): string {
  return `<li class="card"><div class="card__top">
      <span class="card__agent">${escapeHtml(e.from)} → ${escapeHtml(e.to)}</span>
      <span class="badge badge--shadow">${escapeHtml(reasonText(e.reason))}</span></div>
      <p class="card__reasons">${escapeHtml(evidenceText(e.evidence))}</p>
      <time class="card__ts" datetime="${escapeHtml(e.createdAt)}">${fmtDate(e.createdAt)} UTC</time>
    </li>`;
}

export function renderApprovals(data: ApprovalsData): string {
  // P4b: split on the LATEST verdict per forecast, not on every
  // recorded row — a HOLD that a human later approved must not keep
  // showing as pending.
  const latest = latestDecisions(data.decisions);
  const pending = latest.filter(isPendingDecision);
  const decided = latest.filter((d) => !isPendingDecision(d));
  const empty =
    data.decisions.length === 0 && data.events.length === 0
      ? `<p class="apv__status--empty">No approvals or license events yet. Agents in SHADOW will appear here once they make a forecast.</p>`
      : '';
  const pendingList =
    pending.length === 0
      ? `<p class="apv__group-hint">No pending decisions.</p>`
      : `<ul class="apv__list">${pending.map((d) => decisionCard(d, true)).join('')}</ul>`;
  const decidedList =
    decided.length === 0
      ? `<p class="apv__group-hint">No decided approvals yet.</p>`
      : `<ul class="apv__list">${decided.map((d) => decisionCard(d, false)).join('')}</ul>`;
  const eventsList =
    data.events.length === 0
      ? `<p class="apv__group-hint">No license events yet.</p>`
      : `<ul class="apv__list apv__list--events">${data.events.map(approvalEventItem).join('')}</ul>`;
  return `<section class="apv" aria-labelledby="apv-heading">
    <header class="apv__header"><h1 id="apv-heading" class="apv__title">Approvals</h1>
    <p class="apv__subtitle">Decisions awaiting a human, and decisions already made.</p></header>
    ${empty}
    <section class="apv__group" aria-labelledby="apv-pending-label">
      <h2 id="apv-pending-label" class="apv__group-label">Pending decisions <span class="apv__count">(${pending.length})</span></h2>
      <p class="apv__group-hint">Held or shadowed — awaiting a human decision. Approving writes the estimate to the ticket; rejecting records a human rejection and writes nothing.</p>
      ${pendingList}
    </section>
    <section class="apv__group" aria-labelledby="apv-decided-label">
      <h2 id="apv-decided-label" class="apv__group-label">Decided <span class="apv__count">(${decided.length})</span></h2>
      <p class="apv__group-hint">Allowed or rejected — final for this cycle.</p>
      ${decidedList}
    </section>
    <section class="apv__group" aria-labelledby="apv-events-label">
      <h2 id="apv-events-label" class="apv__group-label">License events</h2>
      <p class="apv__group-hint">Autonomy level changes and their evidence.</p>
      ${eventsList}
    </section>
    <footer class="apv__foot"><p>Claimed confidence is what the agent reported; proven hit rate is its calibrated track record. A persistent gap means the agent is over-confident.</p></footer>
  </section>`;
}

// ---------------------------------------------------------------- Reality Check

export function renderRealityCheck(data: RealityCheckData): string {
  const head = `<header class="rc-header"><h1 id="rc-title">Reality Check</h1>
    <p class="rc-sub">Confidence is only worth what reality says it is. This tab compares how sure agents <em>said</em> they were against what actually happened.</p></header>`;
  const explain = `<details class="rc-explain"><summary>What this number means</summary>
    <p>Spearman runs from <code>-1</code> to <code>+1</code>. It measures whether higher stated confidence lines up with better actual outcomes. <code>+1</code> means confidence ranks outcomes perfectly; <code>0</code> means confidence is noise; negative means agents are confidently wrong. Treat it as a track record, not a grade.</p></details>`;
  if (!data.enabled) {
    return `<section class="rc-tab" aria-labelledby="rc-title">${head}
    <div class="rc-card rc-card--muted"><h2 class="rc-card__title">Reality check is off</h2>
    <p class="rc-card__body">The policy has <code>reality.enabled = false</code>. Agents still forecast and resolve, but no correlation is computed, so there is nothing to score here yet.</p>
    <p class="rc-footnote">Turn it on in policy to start tracking calibration.</p></div>
    </section>`;
  }
  if (data.n === 0) {
    return `<section class="rc-tab" aria-labelledby="rc-title">${head}
    <div class="rc-card rc-card--muted"><p class="rc-card__body">No forecasts have resolved yet. Nothing to score.</p></div>
    </section>`;
  }
  // Display heuristic (NOT a policy gate — coordinator decision, build
  // log): show Spearman whenever n >= 2 (mathematically defined); below
  // 10 resolved points the value is a weak signal, labelled as such.
  const weak =
    data.n < 10
      ? `<p class="rc-footnote"><strong>Weak signal — fewer than 10 resolved points.</strong> Treat the value as provisional, not a verdict.</p>`
      : '';
  const valueLabel = data.n < 10 ? 'Spearman (provisional)' : 'Spearman rank correlation';
  return `<section class="rc-tab" aria-labelledby="rc-title">${head}
    <div class="rc-card${data.n < 10 ? ' rc-card--warn' : ''}">
      <div class="rc-metric"><span class="rc-metric__label">${valueLabel}:</span>
      <span class="rc-metric__value">${fmtSpearman(data.spearman)}</span></div>
      <p class="rc-card__body">${escapeHtml(data.note)}</p>
      <p class="rc-card__meta">Based on <strong>${data.n}</strong> resolved forecast${data.n === 1 ? '' : 's'}.</p>
      ${weak}
      ${explain}
    </div>
    </section>`;
}
