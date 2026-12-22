# EARNED

### AI agents earn write access through their track record.

EARNED is a Forge app for Jira that gives AI agents a revocable licence to write estimates.

An agent proposes an estimate, states its confidence, and builds a track record against completed work. Its licence determines when it may act independently and when it needs human approval.

**Autonomy with a record.**

- **Hackathon:** Atlassian Codegeist 2026
- **Category:** Apps for Software Teams
- **Bonus category:** Best Agents — Rovo
- **Platform:** Atlassian Forge, Jira and Rovo
- **Demo video:** https://youtube.com/shorts/6GckUk3sIrM
- **Installation:** See [Installation and setup](#installation-and-setup)

---

## The problem

AI agents can produce convincing estimates. Once the work is complete, those estimates often go unchecked.

Software teams face a difficult choice. They can trust an agent without knowing how well it performs, or keep it from acting independently.

EARNED gives teams a way to make that decision using the agent's forecasting history.

The permission to act can be earned. It can also be lost.

---

## What EARNED does

The EARNED Estimator is a Rovo agent that proposes Story Points for a Jira issue and provides a confidence score.

Before an estimate reaches the issue, EARNED records the forecast and its hashed outcome contract, then evaluates whether the agent may write.

The agent's licence determines the level of human oversight required.

| Licence | Agent behaviour | Human oversight |
|---|---|---|
| SHADOW | Proposes estimates while building a record. | Cannot write independently. A human may approve a proposal. |
| ASSISTED | Has established a qualifying forecasting record. | A human must still approve each write. |
| AUTONOMOUS | May write estimates independently when the gate permits it. | The gate can still hold a proposal. |

Poor forecasting performance can lower the agent's licence level.

---

## Live demonstration

### Jira issue TD-7

**Session date:** 22 December 2026

**Issue:** Add password reset email flow

The following results were recorded during the demonstration session.

| Step | Observed result |
|---|---|
| Agent proposal | 5 Story Points |
| Agent confidence | 0.75 |
| Gate decision | HOLD |
| Gate reason | LICENSE_LEVEL |
| Human action | Approve |
| Estimate written to Jira | 5 Story Points |
| Final issue status | Done |

The session demonstrated a complete human-approved write to a Jira issue.

### What the session established

- The agent proposed an estimate with a confidence score.
- The gate prevented an independent write.
- A human approved the proposal.
- EARNED wrote the estimate to the Jira issue.
- The issue reached Done.

### Licence after this session

The Licenses view remained unchanged after TD-7 reached Done.

No scoring update or licence promotion was observed during the session.

TD-7 was an approved forecast. Under EARNED's evidence policy, approved forecasts are excluded from the record used to grant autonomy.

---

## How it works

### 1. Propose

A user asks the EARNED Estimator to estimate a Jira issue.

The agent returns a proposed Story Points value and a confidence score.

### 2. Record the forecast

EARNED records the forecast before writing an estimate to the issue.

A hashed outcome contract defines how the forecast will be evaluated. The hash records the rules in advance, so the scoring rule cannot be changed after the outcome is known.

### 3. Evaluate the gate

The gate checks whether the agent is permitted to write independently.

When the current licence does not permit an independent write, the proposal is held for human review.

### 4. Review and approve

A reviewer can inspect held proposals in the Approvals dashboard.

Approving a proposal allows EARNED to write the estimate to the Jira issue.

The reviewer can also reject a proposal.

### 5. Evaluate completed work

When an issue reaches Done, the scoring process evaluates eligible forecasts against the final Story Points.

EARNED uses a naive-median baseline as a reference for forecasting performance.

A forecast requires sufficient historical information for the baseline.

### 6. Re-evaluate the licence

Eligible forecasting evidence contributes to the agent's licence assessment.

An agent can progress through SHADOW, ASSISTED and AUTONOMOUS as its record qualifies.

Poor results can lead to demotion.

Completing an issue alone does not guarantee a licence change.

---

## Why approved forecasts do not count

An estimate can influence the outcome it is supposed to predict.

If an agent proposes 5 Story Points and a reviewer writes that estimate to the issue, the team can see the value throughout the work.

The final estimate may then reflect the original suggestion.

This creates an anchoring problem.

EARNED separates permission to write from evidence of forecasting ability.

| Forecast path | Eligible as licence evidence |
|---|---|
| Forecast kept off the issue | Yes, subject to scoring requirements |
| Forecast approved and written to the issue | No |

A successful approval demonstrates that a human-authorized write worked.

It does not establish that the agent predicted the outcome independently.

---

## Dashboard

The EARNED dashboard is available inside Jira.

| View | Purpose |
|---|---|
| Licenses | Review licence levels, qualifying evidence and history. |
| Approvals | Review held proposals and approve or reject them. |
| Backtest | Explore forecasting and licence behaviour using labeled SAMPLE data. |
| Reality Check | Compare estimates with final Story Points. |

### Backtest data

The Backtest view uses bundled SAMPLE data.

It demonstrates how the evaluation and licence mechanisms behave under simulated conditions.

Backtest results must be interpreted as sample results. They do not establish live forecasting performance.

---

## Installation and setup

Install EARNED on Jira Cloud: [Forge installation link](https://developer.atlassian.com/console/install/7483259f-da0c-424c-a346-e02e2595d902?signature=AYABeOJZPQuZGhNhBQHkSxEJYMEAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBCo55seSUadGVNFlBPIKWyQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDD74yQwuYcDiZ8bZGAIBEIA7Y2O5W3MazOhvVD%2BaKvD87vSUe%2BFwdHnyVWiJ50raVhGVkZYdP7ikngKKXPPZCLd9JPN0LUjAQJe7500AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEb7mRDP9ZxE%2FBLoXxfqfyPAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMsNbtS9OvddCp4Ko5AgEQgDv7zzeNZ%2F7C5PGu5QYqi8xMSF2bzOeArMAWknErH6kHO6SIKcLRslgYB6jd824UuHUjfE%2Bos3kpfO2XrQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAe00cNrsqABdwWzTe4oOGzMAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxhiWVCJfriBa5gd3ICARCAO%2FOG9kUgwCARrfvcr%2BdihYLewfGnSJxydW3rOTa%2BG0ZPNa51a3GBlnbdYlf3SLu9bl1aum5PY0N81Q6lAgAAAAAMAAAQAAAAAAAAAAAAAAAAAAWy6MB9oFzTy4jn2BYY2O3%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIGbkTQUQQENRvyM27QpoTVp2oXIu8wM882uynyeNqhDXamwVexoQtW1cmgrO%2Fyk7lCmmDDEiOwfI7qRjVJZ7LX3Ic%3D&product=jira)

### Prerequisites

- A Jira Cloud site with permission to install the app.
- Rovo enabled.
- A Jira project with a Story Points field available on the issue screen.
- Completed issues with Story Points for the relevant issue type to support the historical baseline.

### Try the approval workflow

1. Install EARNED on the Jira Cloud site.
2. Open a project with Story Points configured.
3. Create an issue with a description and leave Story Points empty.
4. Open Rovo Chat and select EARNED Estimator.
5. Ask the agent to estimate the issue.
6. Provide the issue key if requested and confirm the action.
7. Open Apps → EARNED → Approvals.
8. Review the proposed estimate, confidence and gate decision.
9. Select Approve for a held proposal.
10. Return to the Jira issue and verify the written estimate.
11. Move the issue to Done.

This workflow demonstrates a human-approved write.

### Try the independent forecasting workflow

Use a separate issue to examine the scoring path.

1. Ensure the project has completed issues with Story Points for the relevant issue type.
2. Request an estimate for an issue with an empty Story Points field.
3. Leave the forecast unwritten.
4. Allow the team to determine the final Story Points independently.
5. Move the issue to Done.
6. Inspect the available forecast outcome and the Licenses view.

The forecast must meet the scoring requirements before it can contribute to licence evidence.

An individual completed issue does not automatically produce a promotion.

### Explore the SAMPLE backtest

Open Apps → EARNED → Backtest.

Use the labeled SAMPLE data to inspect the simulated evaluation and licence progression.

Keep these results separate from live project evidence.

---

## Built on Atlassian Forge

EARNED integrates the Rovo estimation workflow with Jira issues and a Forge dashboard.

| Forge component | Responsibility |
|---|---|
| `rovo:agent` | EARNED Estimator |
| `action` | Agent actions for the estimation workflow |
| `jira:globalPage` | EARNED dashboard |
| `trigger` | Issue event handling for forecast evaluation |
| `scheduledTrigger` | Forecast expiry and deferred evaluation |
| Forge storage | Forecasts, outcome contracts, licences and gate decisions |

The application separates forecasting rules from Jira and storage integration.

### Repository structure

```text
.github/workflows/        Automation workflows
fixtures/sample-project/  SAMPLE project data
prompts/                  Agent prompts
scripts/                  Project scripts
src/                      Application source
  core/                   Scoring, gate and licensing logic
  adapters/               Jira and storage integration
  handlers/               Forge event and action handlers
static/dashboard/         Dashboard interface
tests/                    Automated tests
manifest.yml              Forge application manifest
package.json              Project dependencies and scripts
vitest.config.ts          Test configuration
```

---

## Verification status

The following table distinguishes the reported demonstration results, automated testing and sample simulations.

| Capability | Evidence | Status |
|---|---|---|
| Estimate and confidence proposal | TD-7 demonstration | Observed |
| HOLD decision with LICENSE_LEVEL | TD-7 demonstration | Observed |
| Human approval and Jira write | TD-7 demonstration | Observed |
| Issue transition to Done | TD-7 demonstration | Observed |
| Scoring update after TD-7 | Licenses view | No update observed |
| Licence promotion after TD-7 | Licenses view | No change observed |
| AUTONOMOUS write behaviour | Automated tests | Covered by tests |
| Live AUTONOMOUS track record | Live project history | Not demonstrated |
| Backtest | Labeled SAMPLE data | Simulation |

### Reported project status

- Automated tests: **250/250 passed**
- Production deployment: **Forge v2.0.0**

The automated test result describes software behaviour under test conditions.

It does not establish live forecasting accuracy or an earned AUTONOMOUS licence in production.

---

## Local development

Install the project dependencies and run the repository checks.

```bash
npm ci
npm run ci
```

For a separate development installation, configure the Forge CLI and register your own application.

```bash
forge register
npm run deploy:dev
forge install --product jira --site <site>.atlassian.net --environment development
```

Use a development site with the required Jira and Rovo configuration.

---

## Current scope and limitations

- EARNED focuses on Jira Story Points estimation.
- The forecasting reference is the final Story Points value.
- Agreement with final Story Points does not establish actual engineering effort or delivery time.
- Approved estimates are excluded from licence evidence to reduce anchoring bias.
- Scoring depends on the availability of suitable historical baseline data.
- AUTONOMOUS behaviour is covered by automated tests.
- A live AUTONOMOUS track record has not been demonstrated.
- The TD-7 session did not show an updated score or licence change.
- Backtest results use labeled SAMPLE data.
- Known limitation: scoring visibility is limited — after TD-7 the Licenses view showed no update, so a scoring change may not be visible immediately in the dashboard.

---

## Why EARNED matters

A team should be able to ask two questions before allowing an AI agent to act independently.

**How well has this agent performed?**

**What happens when its performance deteriorates?**

EARNED connects those questions to the permission to write.

An agent starts with limited authority, earns greater autonomy through qualifying evidence and can lose that authority when its record deteriorates.

**EARNED. Autonomy with a record.**

---

## Licence

MIT. See [LICENSE](./LICENSE).
