// P3 dashboard shell — the ONLY file that touches document / invoke.
//
// All rendering is pure (render.ts); this file wires tabs, shows
// loading / error states, and calls the four resolvers via the real
// @forge/bridge invoke. Nothing here fabricates data: a resolver
// failure renders the error message, never a blank tab.
import { invoke } from '@forge/bridge';
import type { ApprovalsData, BacktestData, LicensesData, RealityCheckData } from '../core/dashboard/data';
import {
  errorHtml,
  loadingHtml,
  renderApprovals,
  renderBacktest,
  renderLicenses,
  renderRealityCheck,
} from './render';

export const TAB_IDS = ['tab-licenses', 'tab-backtest', 'tab-approvals', 'tab-reality-check'] as const;
type TabId = (typeof TAB_IDS)[number];

const TAB_LABELS: Record<TabId, string> = {
  'tab-licenses': 'Licenses',
  'tab-backtest': 'Backtest',
  'tab-approvals': 'Approvals',
  'tab-reality-check': 'Reality Check',
};

const PANE_IDS: Record<TabId, string> = {
  'tab-licenses': 'pane-licenses',
  'tab-backtest': 'pane-backtest',
  'tab-approvals': 'pane-approvals',
  'tab-reality-check': 'pane-reality-check',
};

const loaded = new Set<TabId>();

// Bridge 7.x types invoke<T> as Promise<T | { body: T; metadata? }>
// (InvokeResponse in @forge/bridge/out/types, not re-exported from
// the package index). At runtime the bridge returns the body directly
// unless metadata was requested (invoke.js: "Otherwise, the bridge
// returns the response directly"), and we never request metadata —
// so unwrap only the { body } shape. None of the four resolver
// payloads has a top-level `body` key, so the check is unambiguous.
type BridgeResult<T> = T | { body: T; metadata?: unknown };
function unwrap<T>(res: BridgeResult<T>): T {
  if (res !== null && typeof res === 'object' && 'body' in res) {
    return (res as { body: T }).body;
  }
  return res as T;
}

async function loadTab(tab: TabId): Promise<void> {
  const pane = document.getElementById(PANE_IDS[tab]);
  if (!pane) return;
  const label = TAB_LABELS[tab];
  pane.innerHTML = loadingHtml(label);
  try {
    if (tab === 'tab-licenses') {
      const data = unwrap(await invoke<LicensesData>('getLicenses'));
      pane.innerHTML = renderLicenses(data);
    } else if (tab === 'tab-backtest') {
      const data = unwrap(await invoke<BacktestData>('getBacktest'));
      pane.innerHTML = renderBacktest(data);
    } else if (tab === 'tab-approvals') {
      const data = unwrap(await invoke<ApprovalsData>('getApprovals'));
      pane.innerHTML = renderApprovals(data);
    } else {
      const data = unwrap(await invoke<RealityCheckData>('getRealityCheck'));
      pane.innerHTML = renderRealityCheck(data);
    }
    loaded.add(tab);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    pane.innerHTML = errorHtml(label, message);
  }
}

function selectTab(tab: TabId): void {
  for (const id of TAB_IDS) {
    const button = document.getElementById(id);
    const pane = document.getElementById(PANE_IDS[id]);
    const active = id === tab;
    if (button) button.setAttribute('aria-selected', active ? 'true' : 'false');
    if (pane) pane.hidden = !active;
  }
  if (!loaded.has(tab)) void loadTab(tab);
}

function init(): void {
  for (const id of TAB_IDS) {
    document.getElementById(id)?.addEventListener('click', () => selectTab(id));
  }
  // P4b: Approve / Reject buttons on pending decision cards (event
  // delegation — the pane element survives re-renders, its children
  // do not, so one listener attached here covers every render).
  document.getElementById(PANE_IDS['tab-approvals'])?.addEventListener('click', async (event) => {
    const target = (event.target as HTMLElement).closest('[data-decision-id][data-approve]');
    if (!(target instanceof HTMLElement)) return;
    const decisionId = target.getAttribute('data-decision-id');
    const approve = target.getAttribute('data-approve') === 'true';
    if (!decisionId) return;
    target.setAttribute('disabled', 'true');
    const pane = document.getElementById(PANE_IDS['tab-approvals']);
    if (!pane) return;
    try {
      const res = unwrap(
        await invoke<{ decisionId: string; approve: boolean }, Record<string, unknown>>(
          'decideApproval',
          { decisionId, approve },
        ),
      );
      if (res.status !== 'APPROVED' && res.status !== 'REJECTED') {
        pane.innerHTML = errorHtml('Approvals', String(res.message ?? res.status));
        return;
      }
      await loadTab('tab-approvals');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      pane.innerHTML = errorHtml('Approvals', message);
    }
  });
  selectTab('tab-licenses');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
