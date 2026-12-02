# earned

EARNED — autonomy licence for AI agents on Jira (Codegeist 2026)

AI agents keep promising estimates. Nobody ever grades the promise.
EARNED turns autonomy into something an agent *earns*: every forecast is
recorded in shadow, locked to an outcome contract before it is accepted,
scored (Brier / Wilson / BSS) against a naive baseline, and only then
promotes the agent from SHADOW → ASSISTED → AUTONOMOUS. A gate holds any
action whose claim outruns its proven record.

In SHADOW the agent never writes on its own; a human may always approve.
The licence governs what the agent may write without a human.

- Category: Apps for Software Teams (Codegeist 2026)
- Bonuses: Best Agents (Rovo)
- Stack: Forge (Jira), TypeScript, Custom UI, Rovo agent + actions

## Status

Build status, deploys, and verification evidence live in
`docs/STATUS.md`.

## Repo layout

- `manifest.yml` — Forge modules (dashboard, trigger, actions, `rovo:agent`)
- `src/core/` — pure domain code, no `@forge/*` imports (scoring, contract, gate, snapshot)
- `src/adapters/` — Jira + storage wrappers
- `src/handlers/` — Forge function handlers (see `src/index.ts` for the wiring)
- `prompts/estimator.md` — the Rovo agent prompt
- `static/dashboard/` — Custom UI dashboard (four tabs: Licenses, Backtest, Approvals, Reality Check)
- `fixtures/` — sample data, always labelled SAMPLE (`sample-project`; the SAMPLE backtest fixture lives in `src/adapters/datasource/`)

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
uses Atlassian's own model.
