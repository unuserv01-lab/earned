// Trigger + scheduled sweep handlers (blueprint §5.2, §5.5).
// P0: the issue-updated trigger records a marker in KVS so the smoke test
// can prove the event arrived with its changelog. Resolution scoring and
// license evaluation live in P2.
import { listSmokeMarkers, saveSmokeMarker } from '../adapters/storage/ledger';

interface ChangelogItem {
  field?: string;
  fieldId?: string;
  fromString?: string | null;
  toString?: string | null;
}

interface TriggerEvent {
  issue?: { key?: string; id?: string };
  changelog?: { items?: ChangelogItem[] };
  [key: string]: unknown;
}

export async function onIssueUpdated(event: TriggerEvent): Promise<void> {
  const issueKey = event?.issue?.key ?? 'unknown';
  const items = event?.changelog?.items ?? [];
  const statusItem = items.find((i) => i.field === 'status' || i.fieldId === 'status');
  const marker = {
    at: new Date().toISOString(),
    issueKey,
    itemCount: items.length,
    statusFrom: (statusItem?.fromString as string) ?? null,
    statusTo: (statusItem?.toString as string) ?? null,
    eventKeys: Object.keys(event ?? {}),
  };
  console.log(`onIssueUpdated ${issueKey}: ${JSON.stringify(marker)}`);
  await saveSmokeMarker(`trigger-${issueKey}-${Date.now()}`, {
    kind: 'trigger',
    ref: issueKey,
    payload: JSON.stringify(marker),
    created: Date.now(),
  });
}

export async function sweep(): Promise<void> {
  const markers = await listSmokeMarkers('trigger', 5);
  console.log(`sweep tick: ${markers.length} recent trigger markers in KVS`);
}
