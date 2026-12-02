# EARNED — demo video script (≤ 3 min) + recording instructions

**Status: SCRIPT ONLY — not recorded.** Recording needs a browser
session with Tuan signed in to Jira as aceharival via "Continue with
Google" (our browser sessions were refused sign-in). No screen
recording exists yet; do not claim the video exists.

Narration in English (Codegeist judges). ~360 words ≈ 2:45 at 130 wpm.
On-screen text is English; the Jira UI shown is the live app on the
demo site one-atlas-gyfi (aceharival). Do NOT show the other demo site
unless the take is re-shot there.

## Script

### 0:00–0:15 — Hook (15 s, ~30 words)
*[Screen: Jira issue, empty Story Points field.]*
"AI agents keep promising estimates. Nobody ever grades the promise.
EARNED turns autonomy into something an agent earns."

### 0:15–0:50 — Propose (35 s, ~75 words)
*[Screen: Rovo chat on issue TD-5. Type: 'Estimate this issue'.
Rovo replies: 3 story points, confidence 0.65, short rationale.
Click Confirm.]*
"Here is a real issue. I ask the EARNED Estimator to estimate it.
It proposes three story points at confidence zero point six five.
I confirm — and the forecast is recorded before anything is written
to the issue. It is pending, and hidden. Nothing has been promised
to the team yet."

### 0:50–1:20 — Dashboard tour (30 s, ~65 words)
*[Screen: EARNED dashboard, Licenses tab → Backtest tab → Reality
Check tab. Do NOT click Approvals yet — that is the next scene.]*
"The dashboard shows the record. Licenses: the agent is in SHADOW,
two forecasts, one live, Brier zero point zero nine — it needs
eighteen more before it can be trusted. Backtest: this is sample
data, labelled SAMPLE, with a per-ticket table. Reality Check: one
resolved forecast — not enough data for a correlation yet, and the
tab says so."

### 1:20–1:50 — The completed loop (30 s, ~65 words)
*[Screen: Licenses tab, the SHADOW row + its events. Then issue
TD-4, Done, Story Points 3.]*
"This is the loop, completed live. Issue TD-4 went through it
yesterday: proposed, confirmed, written, moved to Done — and the
resolution ran. The licence row is the receipt: SHADOW, n equals
two, one live, reason 'need eighteen more'. The agent has not earned
autonomy yet, and the app does not pretend otherwise."

### 1:50–2:30 — Approve (40 s, ~85 words)
*[Screen: Approvals tab. TD-5's HOLD card (reasons: LICENSE_LEVEL).
Click Approve. Cut to issue TD-5: Story Points now 3. Back to the
Approvals tab: the card now shows ALLOW + HUMAN_APPROVAL.]*
"The gate held TD-5: the agent's licence is SHADOW, so its estimate
stays off the issue until a human approves. I approve — the estimate
is written, three points, and the approval is recorded with its
reason. The gate never writes on a claim the record does not back."

### 2:30–2:45 — Close (15 s, ~30 words)
*[Screen: Licenses tab once more, then the tagline on a plain card.]*
"Autonomy licence for AI agents on Jira — estimate story points,
earn trust."

**Total: ~2:45. Buffer 15 s for pauses and tab switches.**

## What this video does NOT show (do not fake these shots)
- A live AUTONOMOUS write. No agent has ever written an estimate
  autonomously — that needs 15 live resolutions. The video shows
  SHADOW propose + human approve only, and says so.
- Backtest numbers as real performance. The backtest tab is SAMPLE
  fixture data; the narration labels it SAMPLE on camera.
- The MCP bonus. The `rovo:mcp` module was removed (S6 failed); it
  appears nowhere in the video.
- A production deployment or users. The demo site is a development
  install; nothing in the video claims otherwise.

## Recording instructions (for Tuan / the browser session)
1. Sign in to Jira yourself as aceharival@gmail.com via "Continue
   with Google" on the demo site one-atlas-gyfi. (Our browser
   sessions cannot sign in; this step is yours.)
2. Open issue TD-5 (created for this demo — realistic, not a P0
   smoke row). Do the Rovo propose + Confirm in one continuous take;
   if Rovo's rationale mentions "CI/CD pipeline" on an empty test
   issue, that is the known generic-rationale quirk (S1/S7 note) —
   use a realistic issue description so the rationale is grounded.
3. Record the screen + narration in one pass per section; pauses
   between sections are fine (edit them out). Phone screen recording
   is acceptable if the tabs are legible; desktop browser is better.
4. After recording, check the Approvals tab shows TD-5's HOLD before
   the Approve take — if the tab is empty, the gate writer did not
   run; STOP and report it instead of staging the shot.
5. Export ≤ 3 min, 1080p if possible. Upload to Devpost + link the
   YouTube/Vimeo URL in the submission. Keep the raw takes — if a
   judge asks, the TD-5 approve take IS the live approve
   verification (estimate on the issue + ALLOW + HUMAN_APPROVAL).

## Demo hygiene (rules for this recording and any later demo)
- Use TD-5 (realistic issue) for the propose/approve shots. NEVER
  use a P0 smoke row (TD-2) as demo evidence — P0 rows are excluded
  from licence numbers by design (T-78b) and must not appear in any
  number shown on camera.
- Do NOT resolve TD-5 (move it to Done) on camera without the
  parent's explicit go-ahead: resolving it moves the License row
  n 2→3 ("need 18 more" → "need 17 more") and re-baselines T-20.
  The resolution shot uses TD-4, already resolved 1 Dec.
- Do NOT reset the demo KVS before recording: the License row IS the
  T-20 evidence; resetting it destroys it. A KVS reset is only for
  a SEPARATE demo install, never this one, and only with the
  parent's explicit approval.
- If a take goes wrong, create a NEW issue for the retake — do not
  re-propose TD-5 (a superseded re-proposal creates a new forecast
  and a second HOLD card; the Approvals tab would show two).
- After the recording, the TD-5 approve take doubles as the live
  approve verification: confirm on camera that the estimate (3) is
  on TD-5, the forecast is VISIBLE, and the ALLOW record carries
  HUMAN_APPROVAL — then report those three facts to the parent.
