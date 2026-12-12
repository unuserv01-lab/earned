# EARNED

**Autonomy licences for AI agents on Jira.** An agent does not get write access because someone flipped a switch. It earns it with a track record.

- **Install:** [Install EARNED on Jira](https://developer.atlassian.com/console/install/7483259f-da0c-424c-a346-e02e2595d902?signature=AYABeOJZPQuZGhNhBQHkSxEJYMEAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBCo55seSUadGVNFlBPIKWyQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDD74yQwuYcDiZ8bZGAIBEIA7Y2O5W3MazOhvVD%2BaKvD87vSUe%2BFwdHnyVWiJ50raVhGVkZYdP7ikngKKXPPZCLd9JPN0LUjAQJe7500AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEb7mRDP9ZxE%2FBLoXxfqfyPAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMsNbtS9OvddCp4Ko5AgEQgDv7zzeNZ%2F7C5PGu5QYqi8xMSF2bzOeArMAWknErH6kHO6SIKcLRslgYB6jd824UuHUjfE%2Bos3kpfO2XrQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAe00cNrsqABdwWzTe4oOGzMAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxhiWVCJfriBa5gd3ICARCAO%2FOG9kUgwCARrfvcr%2BdihYLewfGnSJxydW3rOTa%2BG0ZPNa51a3GBlnbdYlf3SLu9bl1aum5PY0N81Q6lAgAAAAAMAAAQAAAAAAAAAAAAAAAAAAWy6MB9oFzTy4jn2BYY2O3%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIGbkTQUQQENRvyM27QpoTVp2oXIu8wM882uynyeNqhDXamwVexoQtW1cmgrO%2Fyk7lCmmDDEiOwfI7qRjVJZ7LX3Ic%3D&product=jira)
- **Demo video:** `<PASTE YOUTUBE LINK>`
- **Codegeist 2026:** Apps for Software Teams · Best Agents (Rovo)

## The problem

AI agents state estimates with confidence, and nobody checks them afterwards. Teams are left to either trust an agent blindly or never let it act.

## What EARNED does

A Rovo agent, **EARNED Estimator**, proposes story points for a Jira issue with a stated confidence. EARNED records the forecast before anything touches the issue, scores it when the work is done, and grants autonomy only when the record supports it.

| Licence | What the agent may write | How it gets there |
|---|---|---|
| **SHADOW** | Nothing on its own. A human may still approve. | Every agent starts here. |
| **ASSISTED** | An estimate, after a human approves it. | At least 20 scored forecasts, beating a naive-median baseline. |
| **AUTONOMOUS** | An estimate without approval, if the gate allows it. | At least 15 live scored forecasts, beating the baseline by a margin, with no demotion in the last 14 days. |

A poor recent record (last 10 live forecasts) demotes the agent one level.

## How it works

1. Ask the agent to estimate an issue whose Story Points field is empty.
2. The forecast is tied to a hashed **outcome contract** (scale, tolerance, resolution rule, expiry) and stored as hidden.
3. The **gate** records a decision. Below AUTONOMOUS it always holds. At AUTONOMOUS it also holds low-confidence or overclaiming forecasts, and keeps a 20% holdout unwritten so the record keeps growing.
4. When the issue moves to Done, the forecast is scored against the final Story Points. A hit is within one step of the scale.
5. The licence is re-evaluated using Wilson lower bound, hit rate against the naive median, and Brier Skill Score (calibration against the agent's own base rate).

**Why approved forecasts do not count.** Once an estimate is written on the issue, the team can see it and may anchor on it. Those forecasts are still resolved, but they are excluded from licence evidence.

## The dashboard

- **Licenses:** current level, evidence and history
- **Approvals:** held forecasts, with Approve and Reject
- **Backtest:** a replay on bundled **SAMPLE** data, including a simulated SHADOW → ASSISTED promotion
- **Reality Check:** whether stated points track final values

## Try it

**You need:** a Jira Cloud site where you are an admin, Rovo enabled, and a project with a **Story Points** field on the issue screen.

1. Install with the link above.
2. In your project, make sure at least one issue of the same type is already **Done with story points**. The naive baseline needs history; without it a forecast waits and is not scored.
3. Create a new issue with a description and leave Story Points empty.
4. Open Rovo chat, pick **EARNED Estimator**, and ask: *Estimate this issue* (give the issue key if asked). Confirm the action.
5. Open **Apps → EARNED**. The forecast appears under **Approvals** as held. Approve it to write the estimate, or leave it unwritten so that it counts as evidence.
6. To see scoring: on an issue you did **not** approve, set the final Story Points and move it to Done. The **Licenses** tab updates.

A fresh install cannot reach ASSISTED in one sitting, because that takes 20 scored forecasts. The Backtest tab shows the promotion logic on SAMPLE data.

## Forge usage

| Module | Purpose |
|---|---|
| `rovo:agent`, `action` | The estimator agent and its two actions |
| `jira:globalPage` | Custom UI dashboard |
| `trigger` | Scores forecasts when an issue changes status |
| `scheduledTrigger` | Hourly: expires old forecasts, retries deferred ones |
| Custom entities (Forge storage) | Forecasts, contracts, licences, gate decisions |

Scopes: `read:jira-work`, `write:jira-work`, `storage:app`. No external egress and no external LLM.

## Run it yourself

```bash
npm install
npm run ci                 # typecheck, lint, tests, UI build, manifest check
forge register             # gives your copy its own app id
npm run deploy:dev
forge install --product jira --site <site>.atlassian.net --environment development
```

Code layout: `src/core/` is pure TypeScript (scoring, gate, licensing) with no Forge imports, `src/adapters/` wraps Jira and storage, `src/handlers/` holds the Forge functions.

## Limits

- One agent and one task category (story point estimation).
- AUTONOMOUS writes are covered by automated tests, not yet by a live record.
- Thresholds are tunable starting values, not statistically derived.
- Backtest figures are SAMPLE data, not real performance.

## Licence

MIT. See [LICENSE](LICENSE).
