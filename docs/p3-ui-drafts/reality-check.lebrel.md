# P3 UI draft — reality-check (Lebrel, verbatim reply)

- Model: lebrel/deepseek-v4.1-flash-uncensored
- Est. tokens in: ~357 (prompt 1425 chars ÷ 4)
- Est. tokens out: ~1846 (reply 7384 chars ÷ 4)
- Est. cost: ~$0.0026 (in $0.0001 @ $0.33/1M + out $0.0024 @ $1.32/1M)
- Token/cost estimates only — the Lebrel helper returns no usage. Date: 2026-12-01.
- Prompt sent (summarised): Reality Check tab — getRealityCheck returns { enabled, spearman, n, note }: enabled/disabled state from policy.reality.enabled, Spearman value + n + plain-English note, and what to show when n is too small to mean anything. Asked for: (1) semantic HTML + plain CSS classes, Atlassian-like neutral styling, covering disabled / enabled-with-data / enabled-but-n-too-small states; (2) vanilla-TS rendering sketch via invoke('getRealityCheck') with loading/error/empty states and the three-state branch; (3) exact English copy matching the SHADOW tone. Concise, code-first output requested.

---

## 1. Layout (semantic HTML + plain CSS)

```html
<section class="rc-tab" aria-labelledby="rc-title">
  <header class="rc-header">
    <h1 id="rc-title">Reality Check</h1>
    <p class="rc-sub">
      Confidence is only worth what reality says it is. This tab compares how
      sure agents <em>said</em> they were against what actually happened.
    </p>
  </header>

  <!-- disabled state -->
  <div class="rc-card rc-card--muted" data-state="disabled" hidden>
    <h2 class="rc-card__title">Reality check is off</h2>
    <p class="rc-card__body">
      The policy has <code>reality.enabled = false</code>. Agents still forecast
      and resolve, but no correlation is computed, so there is nothing to score
      here yet.
    </p>
    <p class="rc-footnote">Turn it on in policy to start tracking calibration.</p>
  </div>

  <!-- enabled, enough data -->
  <div class="rc-card" data-state="enabled" hidden>
    <div class="rc-metric">
      <span class="rc-metric__value" data-bind="spearman">—</span>
      <span class="rc-metric__label">Spearman rank correlation</span>
    </div>
    <p class="rc-card__body" data-bind="note"></p>
    <p class="rc-card__meta">
      Based on <strong data-bind="n">0</strong> resolved forecasts.
    </p>
    <details class="rc-explain">
      <summary>What this number means</summary>
      <p>
        Spearman runs from <code>-1</code> to <code>+1</code>. It measures whether
        higher stated confidence lines up with better actual outcomes.
        <code>+1</code> means confidence ranks outcomes perfectly;
        <code>0</code> means confidence is noise; negative means agents are
        confidently wrong. Treat it as a track record, not a grade.
      </p>
    </details>
  </div>

  <!-- enabled, n too small -->
  <div class="rc-card rc-card--warn" data-state="thin" hidden>
    <h2 class="rc-card__title">Not enough resolved forecasts to mean anything</h2>
    <p class="rc-card__body">
      Only <strong data-bind="n">0</strong> forecasts have resolved. A Spearman
      value on a handful of points is noise — the number below is provisional.
    </p>
    <div class="rc-metric rc-metric--dim">
      <span class="rc-metric__value" data-bind="spearman">—</span>
      <span class="rc-metric__label">Spearman (provisional)</span>
    </div>
    <p class="rc-footnote">
      Recheck once more forecasts resolve. Below ~10 resolved points, ignore the
      sign.
    </p>
  </div>

  <!-- loading / error / empty -->
  <div class="rc-card rc-card--muted" data-state="loading">
    <p class="rc-card__body">Loading reality check…</p>
  </div>
  <div class="rc-card rc-card--error" data-state="error" hidden>
    <h2 class="rc-card__title">Couldn't load the reality check</h2>
    <p class="rc-card__body" data-bind="error"></p>
    <button class="rc-retry" type="button">Retry</button>
  </div>
  <div class="rc-card rc-card--muted" data-state="empty" hidden>
    <p class="rc-card__body">No forecasts have resolved yet. Nothing to score.</p>
  </div>

  <footer class="rc-footer">
    <p class="rc-footnote">
      Every agent starts in SHADOW. Autonomy is earned through a calibrated track
      record — never granted.
    </p>
  </footer>
</section>
```

```css
.rc-tab { font: 14px/1.5 -apple-system, "Segoe UI", Roboto, sans-serif; color: #172b4d; max-width: 640px; }
.rc-header h1 { font-size: 20px; margin: 0 0 4px; }
.rc-sub { color: #44546f; margin: 0 0 16px; }
.rc-card { border: 1px solid #dfe1e6; border-radius: 8px; padding: 16px; background: #fff; margin-bottom: 12px; }
.rc-card--muted { background: #f7f8f9; }
.rc-card--warn { border-color: #e2b203; background: #fffdf5; }
.rc-card--error { border-color: #c9372c; background: #fff7f5; }
.rc-card__title { font-size: 16px; margin: 0 0 8px; }
.rc-card__body { margin: 0 0 8px; }
.rc-card__meta { color: #44546f; margin: 0 0 12px; }
.rc-metric { display: flex; align-items: baseline; gap: 8px; margin-bottom: 8px; }
.rc-metric__value { font-size: 32px; font-weight: 600; font-variant-numeric: tabular-nums; }
.rc-metric--dim .rc-metric__value { color: #6b778c; }
.rc-metric__label { color: #44546f; }
.rc-explain summary { cursor: pointer; color: #0052cc; }
.rc-footnote { color: #6b778c; font-size: 12px; margin: 8px 0 0; }
.rc-retry { border: 1px solid #dfe1e6; background: #fff; border-radius: 4px; padding: 6px 12px; cursor: pointer; }
.rc-footer { margin-top: 8px; }
[hidden] { display: none !important; }
```

## 2. Vanilla-TS rendering sketch

```ts
import { invoke } from '@forge/bridge';

type RealityCheck = { enabled: boolean; spearman: number | null; n: number; note: string };

const MIN_N = 10;
const root = document.querySelector<HTMLElement>('.rc-tab')!;

const show = (state: string) => {
  root.querySelectorAll<HTMLElement>('[data-state]').forEach(el => {
    el.hidden = el.dataset.state !== state;
  });
};
const bind = (key: string, val: string) => {
  root.querySelectorAll<HTMLElement>(`[data-bind="${key}"]`).forEach(el => { el.textContent = val; });
};
const fmt = (v: number | null) => (v == null ? '—' : (v >= 0 ? '+' : '') + v.toFixed(2));

async function render() {
  show('loading');
  let data: RealityCheck;
  try {
    data = await invoke<RealityCheck>('getRealityCheck');
  } catch (e) {
    bind('error', (e as Error)?.message ?? 'Unknown error.');
    show('error');
    return;
  }

  if (!data.enabled) return show('disabled');      // policy off
  if (data.n === 0) return show('empty');           // nothing resolved
  if (data.n < MIN_N) {                             // number is noise
    bind('n', String(data.n));
    bind('spearman', fmt(data.spearman));
    return show('thin');
  }
  bind('n', String(data.n));                        // enough data
  bind('spearman', fmt(data.spearman));
  bind('note', data.note);
  show('enabled');
}

root.querySelector('.rc-retry')?.addEventListener('click', render);
render();
```

Branch order: `!enabled` → `disabled`; `n === 0` → `empty`; `n < MIN_N` → `thin` (provisional value, "means nothing" copy); else `enabled`. `spearman` may be `null` — `fmt` renders `—`.

## 3. Copy

- **Heading:** Reality Check
- **Sub:** Confidence is only worth what reality says it is. This tab compares how sure agents *said* they were against what actually happened.
- **Disabled:** "Reality check is off." — *The policy has `reality.enabled = false`. Agents still forecast and resolve, but no correlation is computed, so there is nothing to score here yet.* Footnote: *Turn it on in policy to start tracking calibration.*
- **Thin:** "Not enough resolved forecasts to mean anything." — *Only {n} forecasts have resolved. A Spearman value on a handful of points is noise — the number below is provisional.* Footnote: *Recheck once more forecasts resolve. Below ~10 resolved points, ignore the sign.*
- **Spearman explanation:** Spearman runs from -1 to +1. It measures whether higher stated confidence lines up with better actual outcomes. +1 means confidence ranks outcomes perfectly; 0 means confidence is noise; negative means agents are confidently wrong. Treat it as a track record, not a grade.
- **Empty:** "No forecasts have resolved yet. Nothing to score."
- **Error:** "Couldn't load the reality check." + message + Retry
- **Loading:** "Loading reality check…"
- **Footer:** Every agent starts in SHADOW. Autonomy is earned through a calibrated track record — never granted.