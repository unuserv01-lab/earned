#!/usr/bin/env bash
# EARNED dev-environment bootstrap — persistent, idempotent, no /tmp.
#
# What it does:
#   1. Makes sure the Forge CLI's persistent config directory exists
#      (~/.config/@forge — the CLI's own default location, under $HOME,
#      so it survives VM replacement; /tmp is wiped on replacement and
#      must never hold config or tokens).
#   2. Turns Forge usage analytics off (non-interactive, so it also works
#      after a VM replacement or when Forge errors in a non-TTY).
#   3. Installs exact dependencies from the lockfile (npm ci).
#   4. Verifies the tree: npm run ci (typecheck + lint + 105 tests +
#      dashboard build + manifest check).
#
# What it NEVER does:
#   - delete data, tokens, or the .git directory;
#   - delete or overwrite ~/.config/@forge/cli-nodejs/config.json
#     (it may hold the Forge login — only `forge settings set` writes to it);
#   - write anything to /tmp that later steps depend on.
#
# Safe to run repeatedly. Exits 0 when all available steps pass.
# If the Forge CLI is not installed, step 2 is SKIPPED with a clear
# message (the npm + verification steps still run) — install it with:
#   npm install -g @forge/cli
# then re-run this script.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

# The Forge CLI in this VM lives in ~/.npm-global/bin, which is not on
# PATH by default. Pick it up if present; otherwise rely on PATH.
if [ -d "$HOME/.npm-global/bin" ]; then
  export PATH="$HOME/.npm-global/bin:$PATH"
fi

# 1. Persistent Forge CLI config location.
#    The CLI stores its settings (and login) under
#    $XDG_CONFIG_HOME/@forge, defaulting to ~/.config/@forge.
#    That directory is under $HOME, which persists across VM
#    replacements — unlike /tmp/forge-config, which is wiped.
#    We only ensure the directory exists; we never delete its contents.
FORGE_CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/@forge"
mkdir -p "$FORGE_CONFIG_DIR"
echo "[bootstrap] Forge config dir OK (persistent, under home): $FORGE_CONFIG_DIR"

# 2. Usage analytics off — required after a VM replacement or when
#    Forge errors in a non-TTY. Skipped (not failed) if forge is absent.
if command -v forge >/dev/null 2>&1; then
  echo "[bootstrap] Forge CLI found: $(forge --version)"
  # Sandbox quirk (verified 1 Dec 2026): the Forge CLI writes its config
  # atomically and chowns the temp file to match config.json's owner:group.
  # In this VM the file is created group `nogroup` (setgid parent dir),
  # and Node's chown() to a group the process is not a member of is
  # denied with EPERM — so `forge settings set` fails even as root.
  # Fix: set the config file's group to our own primary group first
  # (metadata-only change; the file's contents and owner are untouched).
  # Then the CLI's chown becomes a same-group no-op and the write works.
  # Idempotent: chgrp is only run when the group actually differs.
  FORGE_CONFIG_FILE="$FORGE_CONFIG_DIR/cli-nodejs/config.json"
  if [ -f "$FORGE_CONFIG_FILE" ]; then
    CURRENT_GROUP="$(stat -c %G "$FORGE_CONFIG_FILE")"
    MY_GROUP="$(id -gn)"
    if [ "$CURRENT_GROUP" != "$MY_GROUP" ]; then
      chgrp "$MY_GROUP" "$FORGE_CONFIG_FILE"
      echo "[bootstrap] Forge config group fixed: $CURRENT_GROUP -> $MY_GROUP (lets the CLI's atomic write work in this VM)"
    fi
  fi
  forge settings set usage-analytics false --non-interactive
  echo "[bootstrap] Forge usage-analytics set to false"
else
  echo "[bootstrap] SKIP: 'forge' CLI not found on PATH — install with 'npm install -g @forge/cli' and re-run this script"
fi

# 3. Exact dependencies from package-lock.json.
echo "[bootstrap] Installing dependencies (npm ci)..."
npm ci

# 4. Verification: typecheck + lint + tests + dashboard build + manifest.
echo "[bootstrap] Verifying (npm run ci)..."
npm run ci

echo "[bootstrap] DONE — dev environment ready."
