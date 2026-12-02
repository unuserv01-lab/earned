# P3 UI draft — approvals (Lebrel, verbatim reply)

- Model: lebrel/deepseek-v4.1-flash-uncensored
- Est. tokens in: ~383 (prompt 1529 chars ÷ 4)
- Est. tokens out: ~2654 (reply 10614 chars ÷ 4)
- Est. cost: ~$0.0036 (in $0.0001 @ $0.33/1M + out $0.0035 @ $1.32/1M)
- Token/cost estimates only — the Lebrel helper returns no usage. Date: 2026-12-01.
- Prompt sent (summarised): Approvals tab — getApprovals returns { decisions: GateDecision[], events: LicenseEvent[] }: gate decisions (forecast, decision ALLOW/HOLD/SHADOW_ONLY/REJECT, reasons[], claim confidence vs proven hit rate, createdAt) split pending (HOLD/SHADOW_ONLY) vs decided (ALLOW/REJECT); license events with reasons below. Prompt gave GateDecision/LicenseEvent fields and reason codes. Asked for: (1) semantic HTML + plain CSS classes, Atlassian-like neutral styling, pending-vs-decided split; (2) vanilla-TS rendering sketch via invoke('getApprovals') with loading/error/empty states; (3) exact English copy matching the SHADOW tone. Concise, code-first output requested.

---

## 1) Semantic HTML + CSS (no framework)

```html
<!-- Approvals tab -->
<section class="apv" id="approvals-tab" aria-labelledby="apv-heading">
  <header class="apv__header">
    <h1 id="apv-heading" class="apv__title">Approvals</h1>
    <p class="apv__subtitle">
      Every agent starts in SHADOW. Autonomy is earned through a calibrated
      track record — never granted.
    </p>
  </header>

  <!-- Loading / error / empty live here -->
  <div id="apv-status" class="apv__status" role="status" aria-live="polite"></div>

  <!-- PENDING -->
  <section class="apv__group" aria-labelledby="apv-pending-label">
    <h2 id="apv-pending-label" class="apv__group-label">
      Pending decisions <span class="apv__count" data-count="pending"></span>
    </h2>
    <p class="apv__group-hint">Held or shadowed — awaiting more evidence.</p>

    <ul class="apv__list" id="apv-pending-list">
      <!-- decision card template -->
      <li class="card card--pending">
        <div class="card__top">
          <div class="card__forecast">
            <span class="card__agent">agent://forecaster-7</span>
            <span class="card__issue">PROJ-142</span>
          </div>
          <span class="badge badge--hold">HOLD</span>
        </div>

        <ul class="card__reasons">
          <li>Low confidence</li>
          <li>Cooldown active</li>
        </ul>

        <dl class="card__metrics">
          <div class="metric">
            <dt>Claimed confidence</dt>
            <dd class="metric__val">0.82</dd>
          </div>
          <div class="metric metric--proven">
            <dt>Proven hit rate</dt>
            <dd class="metric__val">0.51</dd>
          </div>
          <div class="metric metric--delta">
            <dt>Gap</dt>
            <dd class="metric__val metric__val--neg">−0.31</dd>
          </div>
        </dl>

        <time class="card__ts" datetime="2025-01-01T00:00:00Z">
          2025-01-01 00:00 UTC
        </time>
      </li>
    </ul>
  </section>

  <!-- DECIDED -->
  <section class="apv__group" aria-labelledby="apv-decided-label">
    <h2 id="apv-decided-label" class="apv__group-label">
      Decided <span class="apv__count" data-count="decided"></span>
    </h2>
    <p class="apv__group-hint">Allowed or rejected — final for this cycle.</p>
    <ul class="apv__list" id="apv-decided-list"></ul>
  </section>

  <!-- LICENSE EVENTS -->
  <section class="apv__group" aria-labelledby="apv-events-label">
    <h2 id="apv-events-label" class="apv__group-label">License events</h2>
    <p class="apv__group-hint">Autonomy level changes and their evidence.</p>
    <ul class="apv__list apv__list--events" id="apv-events-list"></ul>
  </section>

  <footer class="apv__foot">
    <p>
      Claimed confidence is what the agent reported; proven hit rate is its
      calibrated track record. A persistent gap means the agent is
      over-confident.
    </p>
  </footer>
</section>
```

```css
/* Neutral, Atlassian-like */
:root {
  --bg: #fff;
  --fg: #172b4d;
  --muted: #626f86;
  --line: #dfe1e6;
  --surface: #f7f8f9;
  --allow: #1f845a;
  --allow-bg: #dcfff1;
  --reject: #ae2a19;
  --reject-bg: #ffeceb;
  --hold: #a54800;
  --hold-bg: #fff3e0;
  --shadow: #6e5dc6;
  --shadow-bg: #f3f0ff;
  --radius: 6px;
}

.apv { color: var(--fg); font: 14px/1.5 -apple-system, "Segoe UI", Roboto, sans-serif; }
.apv__title { font-size: 20px; margin: 0 0 4px; }
.apv__subtitle { color: var(--muted); margin: 0 0 16px; }
.apv__group { margin: 0 0 24px; }
.apv__group-label { font-size: 14px; font-weight: 600; margin: 0 0 2px; }
.apv__group-hint { color: var(--muted); font-size: 12px; margin: 0 0 8px; }
.apv__count { color: var(--muted); font-weight: 400; }
.apv__list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }

.card {
  border: 1px solid var(--line); border-radius: var(--radius);
  background: var(--surface); padding: 12px;
}
.card__top { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
.card__forecast { display: flex; flex-direction: column; }
.card__agent { font-weight: 600; font-family: ui-monospace, monospace; font-size: 12px; }
.card__issue { color: var(--muted); font-size: 12px; }
.card__reasons { margin: 8px 0; padding-left: 18px; color: var(--muted); font-size: 12px; }
.card__metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin: 8px 0 0; }
.metric { background: var(--bg); border: 1px solid var(--line); border-radius: 4px; padding: 6px; }
.metric dt { color: var(--muted); font-size: 11px; }
.metric__val { font-weight: 600; font-variant-numeric: tabular-nums; }
.metric__val--neg { color: var(--reject); }
.metric__val--pos { color: var(--allow); }
.card__ts { display: block; color: var(--muted); font-size: 11px; margin-top: 8px; }

.badge {
  font-size: 11px; font-weight: 700; letter-spacing: .02em;
  padding: 2px 8px; border-radius: 3px; text-transform: uppercase;
}
.badge--allow  { color: var(--allow);  background: var(--allow-bg); }
.badge--reject { color: var(--reject); background: var(--reject-bg); }
.badge--hold   { color: var(--hold);   background: var(--hold-bg); }
.badge--shadow { color: var(--shadow); background: var(--shadow-bg); }

.apv__list--events .card { background: var(--bg); }
.apv__foot { color: var(--muted); font-size: 12px; border-top: 1px solid var(--line); padding-top: 8px; }

.apv__status[hidden] { display: none; }
.apv__status--loading, .apv__status--empty { color: var(--muted); padding: 12px 0; }
.apv__status--error { color: var(--reject); padding: 12px 0; }
```

## 2) Vanilla TS renderer (`src/frontend/index.ts` → `app.js`)

```ts
import { invoke } from '@forge/bridge';

type Decision = 'ALLOW' | 'HOLD' | 'SHADOW_ONLY' | 'REJECT';
interface GateDecision {
  forecast: { agent: string; issue: string };
  decision: Decision;
  reasons: string[];
  claimConfidence: number;
  provenHitRate: number;
  createdAt: string;
}
interface LicenseEvent {
  from: string; to: string; reason: string; evidence: string; createdAt: string;
}
interface Approvals { decisions: GateDecision[]; events: LicenseEvent[]; }

const $ = (id: string) => document.getElementById(id)!;
const PENDING: Decision[] = ['HOLD', 'SHADOW_ONLY'];
const el = (tag: string, cls?: string, text?: string) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

function setStatus(kind: 'loading' | 'error' | 'empty' | null, msg = '') {
  const s = $('apv-status');
  s.className = 'apv__status' + (kind ? ` apv__status--${kind}` : '');
  s.hidden = !kind;
  s.textContent = msg;
}

function decisionCard(d: GateDecision): HTMLLIElement {
  const li = el('li', 'card') as HTMLLIElement;
  const top = el('div', 'card__top');
  const fc = el('div', 'card__forecast');
  fc.append(el('span', 'card__agent', d.forecast.agent),
            el('span', 'card__issue', d.forecast.issue));
  const badge = el('span', `badge badge--${d.decision.toLowerCase().replace('_only','')}`, d.decision);
  top.append(fc, badge);

  const reasons = el('ul', 'card__reasons');
  d.reasons.forEach(r => reasons.append(el('li', '', r)));

  const metrics = el('dl', 'card__metrics');
  const gap = d.provenHitRate - d.claimConfidence;
  const mk = (label: string, val: string, cls = '') => {
    const w = el('div', `metric ${cls}`.trim());
    w.append(el('dt', '', label), el('dd', `metric__val ${gap < 0 && label === 'Gap' ? 'metric__val--neg' : gap > 0 && label === 'Gap' ? 'metric__val--pos' : ''}`.trim(), val));
    return w;
  };
  metrics.append(
    mk('Claimed confidence', d.claimConfidence.toFixed(2)),
    mk('Proven hit rate', d.provenHitRate.toFixed(2), 'metric--proven'),
    mk('Gap', (gap >= 0 ? '+' : '') + gap.toFixed(2), 'metric--delta'),
  );

  const ts = el('time', 'card__ts', new Date(d.createdAt).toISOString().replace('T',' ').slice(0,16) + ' UTC');
  ts.setAttribute('datetime', d.createdAt);

  li.append(top, reasons, metrics, ts);
  return li;
}

function eventCard(e: LicenseEvent): HTMLLIElement {
  const li = el('li', 'card') as HTMLLIElement;
  const top = el('div', 'card__top');
  top.append(
    el('span', 'card__agent', `${e.from} → ${e.to}`),
    el('span', 'badge badge--shadow', e.reason),
  );
  const ev = el('p', 'card__reasons', e.evidence);
  const ts = el('time', 'card__ts', new Date(e.createdAt).toISOString().slice(0,16).replace('T',' ') + ' UTC');
  li.append(top, ev, ts);
  return li;
}

function render({ decisions, events }: Approvals) {
  const pending = decisions.filter(d => PENDING.includes(d.decision));
  const decided = decisions.filter(d => !PENDING.includes(d.decision));

  const pl = $('apv-pending-list'); pl.replaceChildren(...pending.map(decisionCard));
  const dl = $('apv-decided-list'); dl.replaceChildren(...decided.map(decisionCard));
  const el2 = $('apv-events-list'); el2.replaceChildren(...events.map(eventCard));

  document.querySelector('[data-count="pending"]')!.textContent = `(${pending.length})`;
  document.querySelector('[data-count="decided"]')!.textContent = `(${decided.length})`;

  if (!decisions.length && !events.length) {
    setStatus('empty', 'No approvals or license events yet. Agents in SHADOW will appear here once they make a forecast.');
  } else setStatus(null);
}

async function main() {
  setStatus('loading', 'Loading approvals…');
  try {
    const data = await invoke<Approvals>('getApprovals');
    render(data);
  } catch (e) {
    setStatus('error', `Couldn’t load approvals. ${(e as Error).message ?? ''} Retry by reloading the page.`);
  }
}

main();
```

## 3) Copy (exact)

| Slot | Text |
|---|---|
| Tab title | **Approvals** |
| Subtitle | Every agent starts in SHADOW. Autonomy is earned through a calibrated track record — never granted. |
| Pending group label | **Pending decisions** `(n)` |
| Pending hint | Held or shadowed — awaiting more evidence. |
| Decided group label | **Decided** `(n)` |
| Decided hint | Allowed or rejected — final for this cycle. |
| Events group label | **License events** |
| Events hint | Autonomy level changes and their evidence. |
| Metric headers | Claimed confidence · Proven hit rate · Gap |
| Empty state | No approvals or license events yet. Agents in SHADOW will appear here once they make a forecast. |
| Loading | Loading approvals… |
| Error | Couldn’t load approvals. Retry by reloading the page. |
| Footnote | Claimed confidence is what the agent reported; proven hit rate is its calibrated track record. A persistent gap means the agent is over-confident. |
| Badges | ALLOW · HOLD · SHADOW_ONLY · REJECT (uppercased by CSS) |