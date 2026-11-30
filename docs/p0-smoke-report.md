# P0 Smoke Test Report (S1–S7) — living log

Blueprint §16.1. Gates S1–S3 and S7 must pass; S1 and S6 are bonus gates.
P0 is DONE when S1–S3 + S7 pass AND CI is green.

Environment: Forge CLI 16.0.0, Node 24.22.1, demo site
https://one-atlas-gyfi.atlassian.net (active, expires 28 Feb 2027),
logged in as Aceha Rival (aceharival@gmail.com).
App ID: `ari:cloud:ecosystem::app/7483259f-da0c-424c-a346-e02e2595d902`
Developer Space: `earned-dev` (ed5ed124-fd60-4352-b3c0-924054880008).

Scaffold: `forge deploy` clean (lint 0 issues), CI green (typecheck + lint +
6 golden tests + build:ui + check-manifest), installed on the demo site
(development environment). KVS indexes ACTIVE (forecast by-agent, by-issue,
by-key; smoke by-kind, by-key). Smoke harness = temporary `smoke` webtrigger
(token via `forge variables` SMOKE_TOKEN, removed before submission).

## S1 — Rovo agent + one action, called from chat on a ticket

Status: PASS (verified 30 Nov 22:07 WIB, retry #2)
- Deployed + installed: `rovo:agent` earned-estimator (prompt from
  `resource:prompts;estimator.md`) with actions propose-estimate +
  earned-get-license. Deploy + lint accept the module.
- Test issue ready: TD-2 ("EARNED S1 Rovo test issue - estimate this",
  To Do, no estimate yet).
- Retry #2 (22:00–22:07 WIB): Rovo chat → agent "EARNED Estimator" →
  "Estimate this issue" on TD-2. Agent proposed 3 story points,
  confidence 0.75. The proposal is a Rovo "Please review" card — the
  action only executes after the user clicks "Confirm selected"
  (confirmed 22:07; the action records a hidden SHADOW forecast in KVS
  and does NOT write to the Jira issue).
- Verified independently (not from the chat UI alone): forge logs
  `actionPropose recorded fc_earned-estimator_TD-2_1796051261965
  points=3 confidence=0.75 contract=7d2d93cec89b` (15:07:42Z), and
  KVS `kvs-query agent=earned-estimator` → count 1, sampleKeys [TD-2].
- Earlier trap, worth remembering: the agent's chat reply alone does NOT
  prove the action ran — before confirmation the logs and KVS were empty
  (0 rows). The confirm step is part of the S1 test.
- Note: Jira first-run onboarding blocked all pages on the fresh demo
  site (redirect to /jira/get-started, no skip); completed once with
  "Software development" to reach TD-2/Rovo. No other setting changed.

## S2 — Read a ticket changelog via asApp()

Status: PASS
- `GET /rest/api/3/issue/TD-1/changelog` via asApp() returns the full
  changelog after the S3 write:
  `{"created":"2026-11-30T07:33:24.067-0500","author":"earned",
  "items":[{"field":"Story point estimate","from":null,"to":"5"}]}`
- Note: a brand-new issue returns an empty changelog (creation is not a
  change event) — items appear after the first real change.

## S3 — Write an estimate field via asApp()

Status: PASS
- Wrote 5 to `customfield_10016` ("Story point estimate") on TD-1.
  Confirmed value read back = 5. Changelog author = "earned"
  (accountId 712020:838beaef-642e-4b13-8eaa-2c81981f1ad6) — actor = app.

## S4 — Trigger avi:jira:updated:issue receives changelog on Done

Status: PASS
- TD-1 moved To Do → Done (transition id 31). The `onIssueUpdated` trigger
  fired 3× (create, estimate write, Done move). KVS marker + `forge logs`
  both show: `statusFrom: "To Do", statusTo: "Done", itemCount: 2`,
  event keys include `changelog`.
- Bug found + fixed during the test: Jira returns 204 No Content for the
  transition POST; the client only handled 204 for PUT. Fixed (all methods)
  and redeployed; CI green again.

## S5 — Store & query 1,000 rows in KVS entities with an index

Status: PASS
- 1,000 forecast rows written to the `forecast` entity (10 chunks × 100,
  ~3.7–4.4 s per chunk, ~39 s total).
- Indexed query by-agent, limit 100: **47 ms**.
- Full count via cursor pagination: **1,000 rows in 549 ms**.
- Well within the 25 s synchronous function limit.

## S6 — MCP module exposes 1 tool, called from an independent MCP client

Status: FAILED (exchange failed 3× — MCP bonus cut per blueprint; core app unaffected)
- `rovo:mcp` earned-mcp (tool: earned-get-license) + `app.rovo` metadata
  deploy clean. Endpoint: `https://mcp.atlassian.com/forge/7483259f-da0c-424c-a346-e02e2595d902`
- Exposure ENABLED 30 Nov 19:44 (admin.atlassian.com → Connected apps →
  earned DEV → "Expose tools to MCP-compatible apps — Enabled", persisted
  after reload; app-level control, no per-tool toggle).
- OAuth consent APPROVED twice (19:44 and 19:48), both as Aceha Rival;
  fresh authorization code captured from the redirect URL each time
  (5-min lifetime, pasted to the client within ~1 min).
- Token exchange FAILED twice with the same error:
  `InvalidRequestError: authorization_code is invalid`
  (MCP SDK `exchangeAuthorization`, `auth.atlassian.com/oauth/token`).
- RETRY #3 (30 Nov 22:09–22:10 WIB) — FAILED identically. Fresh OAuth
  client registered by the script (`DChWqKROwr3crA6n6zWn7i5kobtIozUt`;
  the old client state was wiped by the VM replacement). Consent
  approved a 3rd time by Tuan. Code issued 22:09:24, 5-min life, and
  this time it was MACHINE-copied: the browser reported the full
  redirect URL and Muse fed the code straight into the waiting script's
  stdin (3,895 bytes) — no hand-copying at all. Exchange still failed
  with the same `InvalidRequestError: authorization_code is invalid`
  (SDK auth.js:133/868, script line 83).
- CONCLUSION: the hand-copy hypothesis is ruled out. Three fresh codes,
  two different dynamically-registered clients, one machine-fed code,
  all rejected identically with a standards-correct request (PKCE S256,
  matching client_id/resource/redirect_uri, codes fresh and unused).
  This points at a systemic incompatibility between the MCP SDK `auth()`
  flow and Atlassian's authorization server for this setup (or an
  Atlassian-side issue with dynamic client registration / the rovo:mcp
  token endpoint). Per the pre-agreed plan, S6 is FAILED and the MCP
  bonus is cut — the core EARNED app (S1–S5 PASS, CI green) is not
  affected. Do NOT ask Tuan for a 4th consent round tonight (3 done).
  A later revisit could try a standard MCP client (MCP Inspector /
  Claude Desktop) or Atlassian support, but the cut stands.
- Diagnosis (Muse, 30 Nov ~19:53): the exchange request itself is
  standards-correct (PKCE S256 verified: state verifier hashes to the
  authorize URL's challenge; client_id sent as public client; resource
  indicator matches discovery; redirect_uri matches; codes fresh and
  unused). Two fresh codes failing identically points at either the
  hand-copied code (3,894 chars, retyped twice) or a difference between
  this manual script and the SDK's built-in `auth()` flow that standard
  clients use (HG ContextOps / Arm's Length verified the same endpoint
  end-to-end with OAuth 2.1 + PKCE). Next step: retry with the SDK's
  `auth()` helper (or a standard MCP client); needs one more browser
  consent round. If that also fails, cut the MCP bonus per blueprint.
- Known upstream wrinkle (Atlassian community, Nov 2026): `asUser` MCP
  tools can return MCP_UNAUTHENTICATED when the app has both Jira and
  Confluence scopes; workaround is to invoke the same actions from a
  Rovo agent in Rovo chat first (i.e. S1) — another reason S1 comes first.

## S7 — Install from ANOTHER site/account via the distribution link

Status: PASS (verified 30 Nov 23:10 WIB)
- Path taken: contributor install, NOT the distribution link (the link does not exist — production is not deployed and Distribution status is "Not sharing"; the lighter contributor path was chosen by Tuan 22:54).
- achrival007@gmail.com added as app contributor (role Viewer) in the developer console 22:57 ("Contributor added — Achmad Rival can now access your app", total contributors 2).
- CLI install as achrival007: `forge install --site one-atlas-fytu.atlassian.net --environment development` → "Install in Jira complete!" (22:57). Site 2: one-atlas-fytu.atlassian.net, ACTIVE, expires 2027-02-28.
- NOTE (corrected 23:12): the Forge CLI holds ONE login globally (credentials in ~/.local/share, NOT per XDG_CONFIG_HOME) — logging in as achrival007 at 22:24 replaced aceharival's CLI login. The two earlier "install as aceharival" failures (22:50) actually ran as achrival007 before the contributor was added. The aceharival CLI login is currently lost (token never recorded); owner CLI actions (deploy, variables) need a fresh aceharival API token.
- Browser test on site 2 (23:12): sign-in as achrival007 (aceharival verified to have NO access to this site), onboarding "Software development", EARNED dashboard loads (shows P0 skeleton), test issue CLSD-6 "Test forecast S7" created, Rovo "EARNED Estimator" proposed 1 story point, confidence 0.75, "Confirm selected" clicked, CLSD-6 NOT edited (SHADOW only).
- Verified independently (not from the chat UI alone): forge logs `actionPropose recorded fc_earned-estimator_CLSD-6_1796055046841 points=1 confidence=0.75 contract=6b6cb5e71ff1` (16:10:46Z).
- Tenant isolation (ChatGPT's raised bar): the site-2 agent reports licence status SHADOW (0/20 forecasts assessed) — it does NOT see site 1's TD-2 forecast; forecast IDs are keyed to the site-2 issue (CLSD-6); the agent only ever saw site-2 issues; the site-2 dashboard shows the generic P0 skeleton, no site-1 data. KVS webtrigger corroboration was NOT possible (SMOKE_TOKEN unreadable — CLI is logged in as achrival007/Viewer, see note above); the forge log is the authoritative record.

## Browser steps needed (parent)

1. **S1 chat call: DONE 22:07** — agent "EARNED Estimator" proposed 3 points, confidence 0.75 on TD-2; verified from forge logs + KVS. (Earlier 21:40 failure was a dead browser task; the retry succeeded.)
2. **S6 retry:** needs one more browser consent round with a fresh code, using the SDK's built-in `auth()` flow (or a standard MCP client) instead of the manual script. **Do NOT ask Tuan to sign in a third time tonight — park until he says so.** (S6 is CUT from P0; see Cuts recorded.)
3. **S7: DONE 23:10** — contributor path used instead of the distribution link; install + tenant-isolation test passed on site 2 (see §S7).

## Cuts recorded

- S6 (MCP bonus, 30 Nov 22:10): `rovo:mcp` cut from P0 after 3 failed token exchanges ("authorization_code is invalid", incl. a machine-fed retry ruling out hand-copy error). Core app unaffected (S1–S5 PASS). Possible later revisit: ONE MCP Inspector attempt before the day-5 cut-line; if it fails identically → Atlassian support.
