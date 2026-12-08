#!/usr/bin/env sh
# One-line installer for Workflow Studio inside Herdr (macOS & Linux).
# Works both locally (`./install.sh`) and remotely via curl:
#   curl -fsSL https://raw.githubusercontent.com/<owner>/<repo>/main/install.sh | sh
set -eu

REPO_SLUG="${WORKFLOW_STUDIO_REPO:-dunhlee/Agents_Workflow}"
REPO_REF="${WORKFLOW_STUDIO_REF:-main}"

if ! command -v herdr-app >/dev/null 2>&1; then
  echo "Error: 'herdr-app' not found on PATH. Install Herdr first: curl -fsSL https://herdr.dev/install.sh | sh" >&2
  exit 1
fi

APP_HOME="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
MOD_DST="$APP_HOME/mods/workflow-studio"
mkdir -p "$MOD_DST"

SCRIPT_DIR=""
if [ -n "${0:-}" ] && [ -f "$0" ]; then
  SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
fi

if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/herdr/mods/workflow-studio/main.js" ]; then
  cp -R "$SCRIPT_DIR/herdr/mods/workflow-studio/"* "$MOD_DST/"
else
  case "$REPO_SLUG" in
    OWNER/*)
      echo "Error: Set WORKFLOW_STUDIO_REPO='<github-user>/<repo>' (or replace OWNER/Agents_Workflow in install.sh before publishing)." >&2
      exit 1
      ;;
  esac
  # A bare ref accepts a branch, a tag or a commit SHA, so installs can be pinned:
  #   curl -fsSL .../install.sh | WORKFLOW_STUDIO_REF=v0.1.1 sh
  case "$REPO_SLUG" in
    */*/*|/*|*/|*[!A-Za-z0-9_./-]*) echo "Error: invalid WORKFLOW_STUDIO_REPO '$REPO_SLUG'" >&2; exit 1 ;;
    */*) ;;
    *) echo "Error: WORKFLOW_STUDIO_REPO must be '<owner>/<repo>'" >&2; exit 1 ;;
  esac
  case "$REPO_REF" in ""|*[!A-Za-z0-9_./-]*) echo "Error: invalid WORKFLOW_STUDIO_REF '$REPO_REF'" >&2; exit 1;; esac
  TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/workflow-studio.XXXXXX")"
  trap 'rm -rf "$TMP_DIR"' EXIT
  echo "Downloading Workflow Studio from github.com/$REPO_SLUG ($REPO_REF)…"
  curl -fsSL "https://codeload.github.com/$REPO_SLUG/tar.gz/$REPO_REF" | tar -xz -C "$TMP_DIR"
  SRC_MOD="$(find "$TMP_DIR" -path '*/herdr/mods/workflow-studio/main.js' | head -n 1)"
  if [ -z "$SRC_MOD" ]; then
    echo "Error: Archive did not contain herdr/mods/workflow-studio/main.js" >&2
    exit 1
  fi
  cp -R "$(dirname "$SRC_MOD")/"* "$MOD_DST/"
fi

herdr-app check "$MOD_DST"
echo "[OK] Installed Workflow Studio GUI mod into $MOD_DST"

# A window is ready once `status` reports its layout (the same test install.ps1 and bin/cli.mjs use).
herdr_ready() { herdr-app status 2>/dev/null | grep -q '"layout"[[:space:]]*:'; }

if ! herdr_ready; then
  echo "Starting Herdr…"
  nohup herdr-app >/dev/null 2>&1 &
  i=0
  while [ $i -lt 30 ]; do
    if herdr_ready; then break; fi
    sleep 0.5
    i=$((i + 1))
  done
fi

# mod.open toggles, so leave an already-open overlay in place (Herdr hot-reloads the updated files).
if herdr-app status 2>/dev/null | tr -d '\n' | grep -q '"overlays"[[:space:]]*:[[:space:]]*\[[^]]*workflow-studio'; then
  echo "[OK] Opened Workflow Studio inside Herdr!"
elif herdr-app do mod.open '{"name":"workflow-studio"}' >/dev/null 2>&1; then
  echo "[OK] Opened Workflow Studio inside Herdr!"
else
  echo "[!] Open Herdr and press Cmd/Ctrl+Shift+P -> 'Workflow Studio: New / Setup Project…'"
fi
