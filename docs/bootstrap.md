# Bootstrap (persistent dev setup)

Run this after cloning the repo, and again after any VM replacement:

```sh
./scripts/bootstrap.sh
```

It is idempotent — safe to run repeatedly — and exits 0 when all
available steps pass. It prints a clear `[bootstrap] ...` status line
per step.

## What it does

1. **Forge CLI config (persistent).** Ensures the directory
   `~/.config/@forge` exists. That is the Forge CLI's own default
   config location (`$XDG_CONFIG_HOME/@forge`, default
   `~/.config/@forge`); it lives under `$HOME`, which survives VM
   replacement. The old `/tmp/forge-config` approach is deliberately
   NOT used: `/tmp` is wiped when the VM is replaced, taking the
   config (and any login state) with it.
2. **Usage analytics off.** Runs
   `forge settings set usage-analytics false --non-interactive`
   (needed after a VM replacement, or when Forge errors in a
   non-TTY). If the `forge` CLI is not installed, this step is
   SKIPPED with a message — install it (`npm install -g @forge/cli`)
   and re-run the script; the other steps still run.
   Known quirk (verified 1 Dec 2026): in this VM the Forge config
   file is created with group `nogroup`, and the CLI's atomic write
   chowns its temp file to match — Node's `chown()` to a group the
   process is not a member of is denied (`EPERM`), so the settings
   command fails even as root. The script works around it by
   changing only the config file's *group* to the current user's
   primary group first (contents and owner untouched), after which
   the write succeeds.
3. **Dependencies.** `npm ci` (exact versions from
   `package-lock.json`).
4. **Verification.** `npm run ci` — typecheck + lint + tests +
   dashboard build + manifest check.

## What it never does

- Delete data, tokens, or the `.git` directory.
- Delete or overwrite `~/.config/@forge/cli-nodejs/config.json`
  (it may hold the Forge login — only `forge settings set` writes
  to it).
- Write anything to `/tmp` that later steps depend on.

## After a VM replacement

1. Re-clone (or restore) the repo, or restore from the git bundle
   (`earned-history-*.bundle`, kept outside `/tmp`).
2. Run `./scripts/bootstrap.sh`.
3. Re-login to Forge if the login was lost
   (`forge login` — the CLI's global login is per-account; see the
   brief §3 note about the aceharival / achrival007 login mix-up).
   The bootstrap script does NOT log you in and never touches
   stored credentials.
