// Manifest check (blueprint §14): every function handler named in
// manifest.yml must be exported by src/index.ts, and every rovo:agent
// action must be declared under `action`. Regex-based on purpose — no YAML
// dependency for a structural check of our own manifest.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const manifest = readFileSync(join(process.cwd(), 'manifest.yml'), 'utf8');
const indexTs = readFileSync(join(process.cwd(), 'src/index.ts'), 'utf8');

const failures: string[] = [];

// 1. function handlers: `handler: index.<export>` must be exported.
const handlers = [...manifest.matchAll(/handler:\s*index\.(\w+)/g)].map((m) => m[1]);
const exported = new Set([
  ...[...indexTs.matchAll(/export\s+const\s+(\w+)/g)].map((m) => m[1]),
  ...[...indexTs.matchAll(/export\s*\{([^}]+)\}/g)].flatMap((m) =>
    m[1].split(',').map((s) => s.trim()),
  ),
]);
for (const h of handlers) {
  if (!exported.has(h)) failures.push(`manifest handler index.${h} is not exported by src/index.ts`);
}

// 2. rovo:agent actions must exist under `action:`.
const agentBlock = manifest.split('rovo:agent:')[1]?.split('\n  rovo:mcp:')[0] ?? '';
const agentActions = [...agentBlock.matchAll(/^\s+-\s+([\w-]+)\s*$/gm)].map((m) => m[1]);
const actionBlock = manifest.split('\n  action:')[1]?.split('\n  rovo:agent:')[0] ?? '';
const actionKeys = [...actionBlock.matchAll(/- key:\s*([\w-]+)/g)].map((m) => m[1]);
for (const a of agentActions) {
  if (!actionKeys.includes(a)) failures.push(`rovo:agent action ${a} is not declared under action:`);
}

// 3. rovo:mcp tools must exist under `action:`.
const mcpBlock = manifest.split('rovo:mcp:')[1]?.split('\n  webtrigger:')[0] ?? '';
const mcpTools = [...mcpBlock.matchAll(/^\s+-\s+([\w-]+)\s*$/gm)].map((m) => m[1]);
for (const t of mcpTools) {
  if (!actionKeys.includes(t)) failures.push(`rovo:mcp tool ${t} is not declared under action:`);
}

if (failures.length > 0) {
  for (const f of failures) console.error(`check-manifest FAIL: ${f}`);
  process.exit(1);
}
console.log(
  `check-manifest OK: ${handlers.length} handlers, ${actionKeys.length} actions, ` +
    `${agentActions.length} agent actions, ${mcpTools.length} MCP tools`,
);
