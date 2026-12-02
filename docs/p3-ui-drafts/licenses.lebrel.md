# P3 UI draft — licenses (Lebrel, verbatim reply)

- Model: lebrel/deepseek-v4.1-flash-uncensored
- Est. tokens in: ~376 (prompt 1504 chars ÷ 4)
- Est. tokens out: ~2111 (reply 8443 chars ÷ 4)
- Est. cost: ~$0.0029 (in $0.0001 @ $0.33/1M + out $0.0028 @ $1.32/1M)
- Token/cost estimates only — the Lebrel helper returns no usage. Date: 2026-12-01.
- Prompt sent (summarised): Licenses tab — getLicenses: License table (agent, category, level badge, n, nLive, hit rate, Wilson low, Brier, BSS, reason, lastDemotionAt + updatedAt together) + license-event history (from/to, reason, evidence, createdAt). Prompt also gave the resolver contract, License fields, reason codes (incl. 'need ${k} more', COOLDOWN_14D, DEMOTION_BRIER, PROMOTION_*), and the live example row (SHADOW, n=2, nLive=1, naiveHit=1, 'need 18 more', brier 0.0925, hitRate 1). Asked for: (1) semantic HTML + plain CSS classes, Atlassian-like neutral styling, narrow Jira global page; (2) vanilla-TS rendering sketch via invoke('getLicenses') with loading/error/empty states; (3) exact English copy matching the tone 'Every agent starts in SHADOW. Autonomy is earned through a calibrated track record — never granted.' Concise, code-first output requested.

---

## 1) Layout (HTML + CSS)

```html
<!-- tab-licenses.html -->
<section class="lic-tab" aria-labelledby="lic-h">
  <header class="lic-head">
    <h2 id="lic-h">Licenses</h2>
    <p class="lic-lede">
      Every agent starts in SHADOW. Autonomy is earned through a calibrated
      track record — never granted.
    </p>
  </header>

  <div id="lic-status" class="lic-status" role="status" aria-live="polite"></div>

  <table class="lic-table" id="lic-table" hidden>
    <thead>
      <tr>
        <th scope="col">Agent</th>
        <th scope="col">Category</th>
        <th scope="col">Level</th>
        <th scope="col" class="num">n</th>
        <th scope="col" class="num">n live</th>
        <th scope="col" class="num">Hit rate</th>
        <th scope="col" class="num">Wilson low</th>
        <th scope="col" class="num">Brier</th>
        <th scope="col" class="num">BSS</th>
        <th scope="col">Reason</th>
        <th scope="col">Last demotion · Updated</th>
      </tr>
    </thead>
    <tbody id="lic-rows"></tbody>
  </table>

  <section class="lic-events" aria-labelledby="ev-h">
    <h3 id="ev-h">License events</h3>
    <p class="lic-sub">Every promotion, demotion, and hold, in order.</p>
    <table class="lic-table" id="ev-table" hidden>
      <thead>
        <tr>
          <th scope="col">When</th>
          <th scope="col">From</th>
          <th scope="col">To</th>
          <th scope="col">Reason</th>
          <th scope="col">Evidence</th>
        </tr>
      </thead>
      <tbody id="ev-rows"></tbody>
    </table>
    <p id="ev-empty" class="lic-empty" hidden>No license events yet.</p>
  </section>

  <p class="lic-foot">
    Wilson low is the lower 95% bound on hit rate. Brier scores calibration
    (lower is better); BSS compares it to the naive base rate. “need N more”
    means the row is short of the sample gate for its next level.
  </p>
</section>
```

```css
/* tab-licenses.css — Atlassian-neutral, narrow global page */
.lic-tab { font: 14px/1.4 -apple-system, "Segoe UI", Roboto, sans-serif;
  color: #172b4d; padding: 16px; max-width: 100%; }
.lic-head h2 { font-size: 16px; margin: 0 0 4px; }
.lic-lede, .lic-sub { color: #44546f; margin: 0 0 12px; font-size: 12px; }
.lic-status { padding: 8px 0; color: #44546f; font-size: 12px; }
.lic-status.error { color: #ae2e24; }

.lic-table { width: 100%; border-collapse: collapse; font-size: 12px;
  table-layout: fixed; }
.lic-table th, .lic-table td {
  text-align: left; padding: 6px 8px; border-bottom: 1px solid #ebecf0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.lic-table th { color: #44546f; font-weight: 600; background: #f7f8f9; }
.lic-table .num { text-align: right; font-variant-numeric: tabular-nums; }

.badge { display: inline-block; padding: 1px 6px; border-radius: 3px;
  font-size: 11px; font-weight: 600; }
.badge.SHADOW    { background: #dfe1e6; color: #44546f; }
.badge.ASSISTED  { background: #deebff; color: #0052cc; }
.badge.AUTONOMOUS{ background: #e3fcef; color: #216e4e; }

.reason { color: #44546f; }
.reason.code { font-family: ui-monospace, monospace; font-size: 11px;
  color: #974f0c; }
.muted { color: #7a869a; }
.lic-empty { color: #7a869a; font-size: 12px; padding: 8px 0; }
.lic-foot { color: #7a869a; font-size: 11px; margin-top: 16px;
  border-top: 1px solid #ebecf0; padding-top: 8px; }
.lic-events { margin-top: 24px; }
```

## 2) Vanilla TS render sketch

```ts
// licenses.ts
import { invoke } from '@forge/bridge';

type Level = 'SHADOW' | 'ASSISTED' | 'AUTONOMOUS';
interface License { agentId: string; categoryId: string; level: Level;
  n: number; nLive: number; hitRate: number; wilsonLow: number;
  brier: number; bss: number; naiveHit: number; updatedAt: string;
  lastDemotionAt?: string; reason: string; }
interface LicenseEvent { fromLevel: Level; toLevel: Level; reason: string;
  evidence: string; createdAt: string; }
interface Payload { licenses: License[]; events: LicenseEvent[]; }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const REASON_COPY: Record<string, string> = {
  COOLDOWN_14D: 'In 14-day cooldown',
  DEMOTION_BRIER: 'Demoted — Brier too high',
  PROMOTION_ASSISTED: 'Promoted to ASSISTED',
  PROMOTION_AUTONOMOUS: 'Promoted to AUTONOMOUS',
  NO_CHANGE: 'No change',
};
const reasonText = (r: string) =>
  r.startsWith('need ') ? r : (REASON_COPY[r] ?? r);
const isCode = (r: string) => !r.startsWith('need ') && r in REASON_COPY;
const fmt = (n: number, d = 3) => Number.isFinite(n) ? n.toFixed(d) : '—';
const fmtDate = (s?: string) =>
  s ? new Date(s).toLocaleString(undefined,
      { dateStyle: 'medium', timeStyle: 'short' }) : null;

function setStatus(msg: string, err = false) {
  const el = $('lic-status');
  el.textContent = msg;
  el.className = 'lic-status' + (err ? ' error' : '');
}

function row(l: License): HTMLTableRowElement {
  const tr = document.createElement('tr');
  const cell = (t: string, cls = '') => {
    const td = document.createElement('td');
    td.textContent = t; if (cls) td.className = cls; tr.append(td); return td;
  };
  cell(l.agentId);
  cell(l.categoryId);
  const lv = cell('', '');
  const b = document.createElement('span');
  b.className = `badge ${l.level}`; b.textContent = l.level; lv.append(b);
  cell(String(l.n), 'num');
  cell(String(l.nLive), 'num');
  cell(fmt(l.hitRate, 2), 'num');
  cell(fmt(l.wilsonLow), 'num');
  cell(fmt(l.brier, 4), 'num');
  cell(fmt(l.bss), 'num');
  const rt = cell(reasonText(l.reason), isCode(l.reason) ? 'reason code' : 'reason');
  rt.title = l.reason;

  // lastDemotionAt + updatedAt shown together; absent demotion is explicit
  const td = document.createElement('td');
  const dem = fmtDate(l.lastDemotionAt);
  const upd = fmtDate(l.updatedAt)!;
  if (dem) {
    td.textContent = `${dem} · ${upd}`;
  } else {
    const m = document.createElement('span');
    m.className = 'muted'; m.textContent = 'never demoted';
    td.append(m, document.createTextNode(` · ${upd}`));
  }
  tr.append(td);
  return tr;
}

function eventRow(e: LicenseEvent): HTMLTableRowElement {
  const tr = document.createElement('tr');
  for (const [t, cls] of [
    [fmtDate(e.createdAt)!, ''],
    [e.fromLevel, ''],
    [e.toLevel, ''],
    [reasonText(e.reason), 'reason'],
    [e.evidence, 'muted'],
  ] as const) {
    const td = document.createElement('td');
    td.textContent = t; if (cls) td.className = cls; tr.append(td);
  }
  return tr;
}

export async function mount() {
  setStatus('Loading licenses…');
  try {
    const { licenses, events } = await invoke<Payload>('getLicenses');

    const rows = $('lic-rows'); rows.replaceChildren();
    const evRows = $('ev-rows'); evRows.replaceChildren();

    if (!licenses.length) {
      setStatus('No licenses yet. Agents appear here once they start in SHADOW.');
      $('lic-table').hidden = true;
    } else {
      setStatus('');
      $('lic-table').hidden = false;
      licenses.forEach(l => rows.append(row(l)));
    }

    if (!events.length) {
      $('ev-table').hidden = true; $('ev-empty').hidden = false;
    } else {
      $('ev-table').hidden = false; $('ev-empty').hidden = true;
      events.forEach(e => evRows.append(eventRow(e)));
    }
  } catch (err) {
    setStatus(`Couldn’t load licenses: ${(err as Error).message ?? err}. Retry.`, true);
    $('lic-table').hidden = true;
  }
}
```

Field display notes: `lastDemotionAt` absent → literal “never demoted” before `updatedAt`; `reason` starting with `need ` renders as plain text, known codes render as a monospace chip with the raw code in `title`; all numerics are right-aligned tabular.

## 3) Copy

- Heading: **Licenses**
- Lede: *Every agent starts in SHADOW. Autonomy is earned through a calibrated track record — never granted.*
- Columns: `Agent` · `Category` · `Level` · `n` · `n live` · `Hit rate` · `Wilson low` · `Brier` · `BSS` · `Reason` · `Last demotion · Updated`
- Loading: *Loading licenses…*
- Empty (licenses): *No licenses yet. Agents appear here once they start in SHADOW.*
- Error: *Couldn’t load licenses: {message}. Retry.*
- Events heading: **License events** — sub: *Every promotion, demotion, and hold, in order.*
- Events empty: *No license events yet.*
- Footnote: *Wilson low is the lower 95% bound on hit rate. Brier scores calibration (lower is better); BSS compares it to the naive base rate. “need N more” means the row is short of the sample gate for its next level.*