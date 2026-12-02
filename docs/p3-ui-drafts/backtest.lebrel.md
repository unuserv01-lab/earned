# P3 UI draft — backtest (Lebrel, verbatim reply)

- Model: lebrel/deepseek-v4.1-flash-uncensored
- Est. tokens in: ~323 (prompt 1292 chars ÷ 4)
- Est. tokens out: ~1587 (reply 6345 chars ÷ 4)
- Est. cost: ~$0.0022 (in $0.0001 @ $0.33/1M + out $0.0021 @ $1.32/1M)
- Token/cost estimates only — the Lebrel helper returns no usage. Date: 2026-12-01.
- Prompt sent (summarised): Backtest tab — getBacktest returns { result, source: 'SAMPLE' }: metric cards (Brier, Wilson, BSS, ECE, hit rate vs naive) + per-ticket table (issue, agent points, final value, hit?). Prompt stressed the SAMPLE fixture banner must say numbers come from the SAMPLE fixture, not live data. Asked for: (1) semantic HTML + plain CSS classes, Atlassian-like neutral styling, with the SAMPLE banner; (2) vanilla-TS rendering sketch via invoke('getBacktest') with loading/error/empty states; (3) exact English copy matching the SHADOW tone. Concise, code-first output requested.

---

```html
<!-- Backtest tab — static/dashboard/index.html (tab pane) -->
<section class="tab-pane" id="tab-backtest" role="tabpanel" aria-labelledby="tab-backtest-label">
  <header class="pane-header">
    <h2 id="tab-backtest-label">Backtest</h2>
    <p class="pane-sub">Historical replay of agent points against resolved outcomes. Autonomy is earned through a calibrated track record — never granted.</p>
  </header>

  <div class="banner banner--sample" role="status">
    <strong>SAMPLE fixture.</strong>
    These numbers come from the SAMPLE fixture — not live data. Treat them as a shape, not a signal.
  </div>

  <div id="backtest-state" class="state" hidden></div>

  <div id="backtest-body" hidden>
    <div class="metric-grid" id="backtest-metrics"><!-- cards injected --></div>

    <table class="data-table" aria-describedby="backtest-footnote">
      <caption class="visually-hidden">Per-ticket backtest rows (SAMPLE fixture)</caption>
      <thead>
        <tr>
          <th scope="col">Issue</th>
          <th scope="col" class="num">Agent points</th>
          <th scope="col" class="num">Final value</th>
          <th scope="col">Hit?</th>
        </tr>
      </thead>
      <tbody id="backtest-rows"><!-- rows injected --></tbody>
    </table>

    <p id="backtest-footnote" class="footnote">
      Source: SAMPLE fixture. Hit = agent points landed on the correct side of the final value. Brier and BSS are proper scores; lower Brier is better, positive BSS beats the naive baseline.
    </p>
  </div>
</section>
```

```css
/* styles.css — Atlassian-ish neutral */
:root{--n0:#fff;--n10:#f7f8f9;--n20:#ebecf0;--n50:#97a0af;--n200:#6b778c;--n800:#172b4d;--n900:#091e42;--b400:#0052cc;--r400:#de350b;--g400:#00875a;--y50:#fffae6;--y300:#ffc400}
*{box-sizing:border-box}
body{font:14px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:var(--n900);margin:0;padding:16px;background:var(--n0)}
.pane-header h2{margin:0 0 4px;font-size:16px}
.pane-sub{margin:0 0 12px;color:var(--n200)}
.banner{padding:10px 12px;border-radius:3px;margin:0 0 16px;border-left:3px solid var(--y300);background:var(--y50);color:var(--n900)}
.metric-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin:0 0 16px}
.card{border:1px solid var(--n20);border-radius:3px;padding:10px 12px;background:var(--n10)}
.card__label{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--n200);margin:0 0 4px}
.card__value{font-size:20px;font-weight:600;color:var(--n900);margin:0}
.card__hint{font-size:11px;color:var(--n200);margin:4px 0 0}
.data-table{width:100%;border-collapse:collapse;font-size:13px}
.data-table th,.data-table td{text-align:left;padding:8px;border-bottom:1px solid var(--n20)}
.data-table th{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--n200);font-weight:600}
.data-table .num{text-align:right;font-variant-numeric:tabular-nums}
.pill{display:inline-block;padding:1px 8px;border-radius:10px;font-size:12px;font-weight:600}
.pill--hit{background:#e3fcef;color:var(--g400)}
.pill--miss{background:#ffebe6;color:var(--r400)}
.state{padding:16px;border:1px dashed var(--n20);border-radius:3px;color:var(--n200)}
.state--error{border-color:var(--r400);color:var(--r400)}
.footnote{font-size:12px;color:var(--n200);margin:12px 0 0}
.visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
```

```ts
// main.ts — vanilla TS, no framework
import { invoke } from '@forge/bridge';

type Row = { issueKey: string; agentPoints: number; finalValue: number; hit: boolean };
type Result = {
  brier: number; wilsonLow: number; bss: number; ece: number;
  hitRate: number; naiveHitRate: number; rows: Row[];
};
type Resp = { result: Result | null; source: 'SAMPLE' };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const fmt = (n: number, d = 3) => Number.isFinite(n) ? n.toFixed(d) : '—';
const pct = (n: number) => Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : '—';

function card(label: string, value: string, hint: string): string {
  return `<div class="card"><p class="card__label">${label}</p><p class="card__value">${value}</p><p class="card__hint">${hint}</p></div>`;
}

function renderMetrics(r: Result): void {
  $('backtest-metrics').innerHTML = [
    card('Brier', fmt(r.brier), 'Lower is better'),
    card('Wilson low', fmt(r.wilsonLow), 'Lower bound, 95%'),
    card('BSS', fmt(r.bss), '> 0 beats naive'),
    card('ECE', fmt(r.ece), 'Calibration error'),
    card('Hit rate', pct(r.hitRate), `vs naive ${pct(r.naiveHitRate)}`),
  ].join('');
}

function renderRows(rows: Row[]): void {
  $('backtest-rows').innerHTML = rows.map(row => `
    <tr>
      <td><code>${row.issueKey}</code></td>
      <td class="num">${fmt(row.agentPoints, 2)}</td>
      <td class="num">${fmt(row.finalValue, 2)}</td>
      <td><span class="pill ${row.hit ? 'pill--hit' : 'pill--miss'}">${row.hit ? 'Hit' : 'Miss'}</span></td>
    </tr>`).join('');
}

function state(msg: string, isError = false): void {
  const el = $('backtest-state');
  el.hidden = false;
  el.className = `state${isError ? ' state--error' : ''}`;
  el.textContent = msg;
  $('backtest-body').hidden = true;
}

async function load(): Promise<void> {
  state('Loading backtest…');
  try {
    const { result, source } = await invoke<Resp>('getBacktest');
    if (!result || result.rows.length === 0) {
      state(`No backtest rows in the ${source} fixture yet. Run a replay to populate this tab.`);
      return;
    }
    $('backtest-state').hidden = true;
    $('backtest-body').hidden = false;
    renderMetrics(result);
    renderRows(result.rows);
  } catch (e) {
    state(`Could not load backtest. ${(e as Error).message ?? 'Resolver call failed.'}`, true);
  }
}

document.addEventListener('DOMContentLoaded', () => { void load(); });
```

Notes:
- Banner is unconditional and above the fold; the footnote repeats the SAMPLE provenance so a screenshot can't lose it.
- `hit` renders as a Hit/Miss pill, not a boolean — scannable and color-coded (green/red on neutral).
- Empty state names the fixture (`${source}`) so a missing fixture reads differently from a resolver error.
- Hit rate card pairs the number with the naive baseline inline; BSS hint encodes direction so nobody has to look it up.