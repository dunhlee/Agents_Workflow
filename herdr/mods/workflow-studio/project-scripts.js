// Shell snippets. Every value reaches them as a positional argument ("$1"...), never as script text.
// Write "$2" to "$1". Existing file: kept unless "$3" = 1 (overwrite); a differing one is first copied to "$1.bak".
export const WRITE_FILE_SH = 'mkdir -p "$(dirname "$1")" || exit 1; '
  + 'if [ -f "$1" ]; then [ "$3" = 1 ] || exit 0; printf "%s" "$2" | cmp -s - "$1" && exit 0; cp -p "$1" "$1.bak" || exit 1; fi; '
  + 'printf "%s" "$2" > "$1"';
// Retire a vendor file only if this wizard wrote it (marker "$2"); it is kept as "$1.bak".
export const RETIRE_FILE_SH = '[ -f "$1" ] && grep -qF "$2" "$1" && mv -f "$1" "$1.bak"; exit 0';
// Append each missing line ("$2"...) to the ignore file "$1" without touching existing entries.
export const MERGE_GITIGNORE_SH = 'f="$1"; shift; touch "$f" || exit 1; cr=$(printf "\\r"); for l in "$@"; do '
  + 'grep -qxF -e "$l" -e "$l$cr" "$f" && continue; '
  + '[ -s "$f" ] && [ -n "$(tail -c 1 "$f")" ] && echo >> "$f"; printf "%s\\n" "$l" >> "$f"; done';
// Prints "<root|nested>\t<toplevel>\t<branch>" when "$1" is inside a Git work tree, else nothing.
// A folder that does not exist yet is probed from its nearest existing parent: if that parent is in a
// repository, the new folder would be nested in it. root/nested is decided on physical paths (pwd -P),
// so symlinked folders (macOS /tmp -> /private/tmp) and case differences on case-insensitive disks
// (macOS, Windows) don't look like a nested folder.
export const GIT_PROBE_SH = 'd="$1"; walked=0; while [ ! -d "$d" ]; do p=$(dirname "$d"); '
  + 'case "$p" in "$d"|.) exit 0;; esac; d=$p; walked=1; done; '
  + 'cd "$d" 2>/dev/null || exit 0; top=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0; '
  + 'lc() { printf "%s" "$1" | tr "[:upper:]" "[:lower:]"; }; '
  + 'here=$(pwd -P); root=$(cd "$top" && pwd -P); '
  + 'if [ "$walked" = 0 ] && [ "$(lc "$here")" = "$(lc "$root")" ]; then kind=root; else kind=nested; fi; '
  + 'printf "%s\\t%s\\t%s" "$kind" "$top" "$(git symbolic-ref -q --short HEAD || echo main)"';
// Prints herdr-core's settings folder as hc itself resolves it: %APPDATA%\herdr-core on Windows,
// else $XDG_CONFIG_HOME/herdr-core, defaulting to ~/.config/herdr-core (macOS and Linux). "$1": win | unix.
export const CORE_DIR_SH = 'if [ "$1" = win ]; then d=${APPDATA:-}; else d=${XDG_CONFIG_HOME:-}; '
  + 'case "$d" in /*) ;; *) d="$HOME/.config";; esac; fi; '
  + '[ -n "$d" ] && printf "%s/herdr-core" "$d" | tr ' + "'\\\\' '/'";
// New repo: init on "$2" and make a baseline commit of ONLY the files this wizard wrote ("$3"...),
// so a folder holding secrets or build output never lands in history by accident.
export const GIT_BASELINE_SH = 'cd "$1" || exit 1; b="$2"; shift 2; '
  + '{ [ -d .git ] || git init -q -b "$b"; } || exit 1; '
  + 'git rev-parse -q --verify HEAD >/dev/null && exit 0; '
  + 'git add -- "$@" && git commit -q -m "chore: bootstrap multi-agent workflow"';

// Prints "<bin>\t<found>\t<found by Herdr's terminals>" (1 or 0) for each argument, then
// "just-version\t<just --version>". The second answer uses the PATH the core started with
// ($WF_CORE_PATH, see runSh), which differs only on macOS/Linux after an install.
export const TOOL_PROBE_SH = 'for b in "$@"; do if command -v "$b" >/dev/null 2>&1; then f=1; else f=0; fi; '
  + 'if ( PATH=$WF_CORE_PATH; command -v "$b" ) >/dev/null 2>&1; then c=1; else c=0; fi; '
  + 'printf "%s\\t%s\\t%s\\n" "$b" "$f" "$c"; done; '
  + 'printf "just-version\\t%s\\n" "$(just --version 2>/dev/null | head -n 1)"';

// Exit 3 when the existing file "$1" does not mention "$2" (a project generated before per-project
// template names still dispatches to the shared ones), else 0.
export const MENTIONS_SH = '[ -f "$1" ] || exit 0; grep -qF -e "$2" "$1" && exit 0; exit 3';
