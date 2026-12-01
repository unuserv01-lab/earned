# earned

EARNED — autonomy licence for AI agents on Jira (Codegeist 2026)

AI agents keep promising estimates. Nobody ever grades the promise.
EARNED turns autonomy into something an agent *earns*: every forecast is
recorded in shadow, locked to an outcome contract before it is accepted,
scored (Brier / Wilson / BSS) against a naive baseline, and only then
promotes the agent from SHADOW → ASSISTED → AUTONOMOUS. A gate holds any
action whose claim outruns its proven record.

- Category: Apps for Software Teams (Codegeist 2026)
- Bonuses attempted: Best Agents (Rovo), Best app with Atlassian MCP
- Stack: Forge (Jira), TypeScript, Custom UI, Rovo agent + actions, `rovo:mcp`

## Status

P0 (smoke test S1–S7) — COMPLETE: S1–S3 + S7 PASS, S6 CUT (MCP bonus),
CI green (local + GitHub Actions run #18). See `docs/p0-smoke-report.md`
for the per-gate evidence log and `docs/p0-freeze.md` for the frozen
interfaces (baseline `22ad425`, GitHub `e264c8c`).

P1 (pure-TypeScript core) — IMPLEMENTED: Fibonacci scale helpers,
canonical contract lock, scoring (Brier / Wilson / BSS / ECE / Spearman),
licensing engine (`evaluateLicense`, `computeEvidence`), autonomy gate
(`gate`, deterministic holdout), snapshot replay + leakage tests, kNN and
naive-median estimators. All pure TypeScript, no Forge imports; 172 tests
green (105 P1 + 33 R-P1-1: T-01–T-18b, T-22, T-23 in licensing, T-19/T-19b/
T-20 in the license writer). See `docs/p1-build-log.md` for the per-commit evidence trail.

## Repo layout

- `manifest.yml` — Forge modules (dashboard, trigger, actions, `rovo:agent`, `rovo:mcp`)
- `src/core/` — pure domain code, no `@forge/*` imports (scoring, contract, gate, snapshot)
- `src/adapters/` — Jira + storage wrappers
- `src/handlers/` — Forge function handlers (see `src/index.ts` for the wiring)
- `prompts/estimator.md` — the Rovo agent prompt
- `static/dashboard/` — Custom UI dashboard (minimal skeleton in P0)
- `fixtures/` — sample data, always labelled SAMPLE (P3, not yet present)

## Development

```bash
npm install
npm run ci          # typecheck + lint + test + UI build check
forge deploy --environment development
forge install --product jira --site <site>.atlassian.net --environment development
forge tunnel        # local debug
forge logs          # runtime logs
```

No egress by default. No external LLM is called by the app; the Rovo agent
uses Atlassian's own model. All cost figures for the build itself are tracked
in the Lebrel burn budget (stream `earned-p0`).
