// Workflow Studio: native Herdr GUI wizard for choosing your Orchestrator + Implementer agents
// directly from the coding agent CLIs installed on your machine.
import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import {
  exec, hc, home, checking, spaces, knownAgents, pickFolder, run, shared, setShared,
  openOverlay, closeOverlay, notify, theme, settings, window as appWindow, props as blockProps,
} from "herdr";
import {
  STACKS, RIGORS, workerTierHint, displayNameForAgent, commandForAgent, leadArgvForAgent,
  buildHerdrTemplates, buildProjectFiles, GENERATED_MARKER, templatePrefix, templateNames,
  GATE_TOOLS, JUST_MIN_VERSION, gateTools, AGENT_INSTALLERS, setupScript,
  ADD_GIT_SH_TO_USER_PATH_PS, UNIX_EXTRA_PATH,
} from "./templates.js";
import { STATUS_LEDGER_MD } from "./protocols.js";

const BOOT_PROMPT = "Read ORCHESTRATOR.md, PROJECT.md, and MODELS.md, and run 'hc --skill' once. Inspect this repo and confirm whether PROJECT.md or justfile need adjustments. If the workflow files are not yet committed on the base branch, propose committing them before the first 'just wt-new' (worktrees only see committed files). Then let me know you are ready as Orchestrator.";

// Shell snippets. Every value reaches them as a positional argument ("$1"...), never as script text.
// Write "$2" to "$1". Existing file: kept unless "$3" = 1 (overwrite); a differing one is first copied to "$1.bak".
const WRITE_FILE_SH = 'mkdir -p "$(dirname "$1")" || exit 1; '
  + 'if [ -f "$1" ]; then [ "$3" = 1 ] || exit 0; printf "%s" "$2" | cmp -s - "$1" && exit 0; cp -p "$1" "$1.bak" || exit 1; fi; '
  + 'printf "%s" "$2" > "$1"';
// Retire a vendor file only if this wizard wrote it (marker "$2"); it is kept as "$1.bak".
const RETIRE_FILE_SH = '[ -f "$1" ] && grep -qF "$2" "$1" && mv -f "$1" "$1.bak"; exit 0';
// Append each missing line ("$2"...) to the ignore file "$1" without touching existing entries.
const MERGE_GITIGNORE_SH = 'f="$1"; shift; touch "$f" || exit 1; cr=$(printf "\\r"); for l in "$@"; do '
  + 'grep -qxF -e "$l" -e "$l$cr" "$f" && continue; '
  + '[ -s "$f" ] && [ -n "$(tail -c 1 "$f")" ] && echo >> "$f"; printf "%s\\n" "$l" >> "$f"; done';
// Prints "<root|nested>\t<toplevel>\t<branch>" when "$1" is inside a Git work tree, else nothing.
// A folder that does not exist yet is probed from its nearest existing parent: if that parent is in a
// repository, the new folder would be nested in it. root/nested is decided on physical paths (pwd -P),
// so symlinked folders (macOS /tmp -> /private/tmp) and case differences on case-insensitive disks
// (macOS, Windows) don't look like a nested folder.
const GIT_PROBE_SH = 'd="$1"; walked=0; while [ ! -d "$d" ]; do p=$(dirname "$d"); '
  + 'case "$p" in "$d"|.) exit 0;; esac; d=$p; walked=1; done; '
  + 'cd "$d" 2>/dev/null || exit 0; top=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0; '
  + 'lc() { printf "%s" "$1" | tr "[:upper:]" "[:lower:]"; }; '
  + 'here=$(pwd -P); root=$(cd "$top" && pwd -P); '
  + 'if [ "$walked" = 0 ] && [ "$(lc "$here")" = "$(lc "$root")" ]; then kind=root; else kind=nested; fi; '
  + 'printf "%s\\t%s\\t%s" "$kind" "$top" "$(git symbolic-ref -q --short HEAD || echo main)"';
// Prints herdr-core's settings folder as hc itself resolves it: %APPDATA%\herdr-core on Windows,
// else $XDG_CONFIG_HOME/herdr-core, defaulting to ~/.config/herdr-core (macOS and Linux). "$1": win | unix.
const CORE_DIR_SH = 'if [ "$1" = win ]; then d=${APPDATA:-}; else d=${XDG_CONFIG_HOME:-}; '
  + 'case "$d" in /*) ;; *) d="$HOME/.config";; esac; fi; '
  + '[ -n "$d" ] && printf "%s/herdr-core" "$d" | tr ' + "'\\\\' '/'";
// New repo: init on "$2" and make a baseline commit of ONLY the files this wizard wrote ("$3"...),
// so a folder holding secrets or build output never lands in history by accident.
const GIT_BASELINE_SH = 'cd "$1" || exit 1; b="$2"; shift 2; '
  + '{ [ -d .git ] || git init -q -b "$b"; } || exit 1; '
  + 'git rev-parse -q --verify HEAD >/dev/null && exit 0; '
  + 'git add -- "$@" && git commit -q -m "chore: bootstrap multi-agent workflow"';

// Prints "<bin>\t<found>\t<found by Herdr's terminals>" (1 or 0) for each argument, then
// "just-version\t<just --version>". The second answer uses the PATH the core started with
// ($WF_CORE_PATH, see runSh), which differs only on macOS/Linux after an install.
const TOOL_PROBE_SH = 'for b in "$@"; do if command -v "$b" >/dev/null 2>&1; then f=1; else f=0; fi; '
  + 'if ( PATH=$WF_CORE_PATH; command -v "$b" ) >/dev/null 2>&1; then c=1; else c=0; fi; '
  + 'printf "%s\\t%s\\t%s\\n" "$b" "$f" "$c"; done; '
  + 'printf "just-version\\t%s\\n" "$(just --version 2>/dev/null | head -n 1)"';

// Exit 3 when the existing file "$1" does not mention "$2" (a project generated before per-project
// template names still dispatches to the shared ones), else 0.
const MENTIONS_SH = '[ -f "$1" ] || exit 0; grep -qF -e "$2" "$1" && exit 0; exit 3';

// Prints the name of each stack marker file ("$2"...) found directly in folder "$1", one per line.
// A folder that does not exist yet prints nothing.
const STACK_PROBE_SH = 'd="$1"; shift; [ -d "$d" ] || exit 0; for f in "$@"; do [ -e "$d/$f" ] && printf "%s\\n" "$f"; done; exit 0';

// Marker files at a project's root, per stack. A folder whose markers point at one stack gets it;
// none, or more than one (a polyglot root), gets "general", whose gates the lead configures.
const STACK_MARKERS = {
  rust: ["Cargo.toml"],
  go: ["go.mod"],
  typescript: ["package.json", "tsconfig.json"],
  python: ["pyproject.toml", "setup.py", "setup.cfg", "requirements.txt", "Pipfile"],
};

// { stack, found: [marker files] } for the marker names a probe printed.
function stackFromMarkers(found) {
  const stacks = Object.keys(STACK_MARKERS).filter((k) => STACK_MARKERS[k].some((f) => found.includes(f)));
  return { stack: stacks.length === 1 ? stacks[0] : "general", found, stacks };
}

// Updates. Releases are this repo's vX.Y.Z tags; MOD_VERSION must equal package.json's "version"
// and the tag it ships in. Nothing reaches the network until the person clicks "Check for updates".
const MOD_VERSION = "0.1.11";
const UPDATE_REPO = "dunhlee/Agents_Workflow";
const RELEASE_TAG_RE = /^v(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;

function versionParts(v) {
  const m = RELEASE_TAG_RE.exec(v.startsWith("v") ? v : "v" + v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

// The newest vX.Y.Z tag in `git ls-remote --tags --refs` output, or null.
function latestReleaseTag(lsRemote) {
  let best = null;
  for (const line of String(lsRemote).split(/\r?\n/)) {
    const ref = line.split("\t")[1] || "";
    if (!ref.startsWith("refs/tags/")) continue;
    const tag = ref.slice("refs/tags/".length);
    const parts = versionParts(tag);
    if (parts && (!best || compareVersions(parts, best.parts) > 0)) best = { tag, parts };
  }
  return best ? best.tag : null;
}

// PowerShell's -EncodedCommand takes base64 of UTF-16LE. The script then reaches PowerShell with no
// quotes or `$` for the tab's own shell to reinterpret on the way.
function psEncodedCommand(script) {
  const bytes = [];
  for (let i = 0; i < script.length; i++) {
    const c = script.charCodeAt(i);
    bytes.push(c & 255, c >> 8);
  }
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
    out += A[(n >> 18) & 63] + A[(n >> 12) & 63]
      + (i + 1 < bytes.length ? A[(n >> 6) & 63] : "=") + (i + 2 < bytes.length ? A[n & 63] : "=");
  }
  return out;
}

// The argv for a tab that runs release `tag`'s own installer, pinned to that tag.
function updateArgv(tag, isWin) {
  if (!RELEASE_TAG_RE.test(tag)) throw new Error(`Not a release tag: ${tag}`);
  const raw = `https://raw.githubusercontent.com/${UPDATE_REPO}/${tag}`;
  if (isWin) {
    const script = "[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor 3072; "
      // TrimStart: a BOM in a release's install.ps1 would reach iex as text and break its parse.
      + `$env:WORKFLOW_STUDIO_REF = '${tag}'; (irm ${raw}/install.ps1).TrimStart([char]0xFEFF) | iex`;
    return ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", psEncodedCommand(script)];
  }
  return ["sh", "-c", `curl -fsSL ${raw}/install.sh | WORKFLOW_STUDIO_REF=${tag} sh`];
}

// Windows passes argv as one command line. An argument without a space or tab goes unquoted, and
// the MSYS runtime behind Git's sh.exe then splits it on newlines and expands globs in it ("*.lcov"
// became matching file names). So every argument is sent with one leading space, which forces
// quoting, and this prologue strips it again before the script runs. Harmless on macOS/Linux.
// It then keeps the PATH the program started with as $WF_CORE_PATH and puts the folders in the
// first argument (macOS/Linux: the login shell's current PATH, see freshPath) in front of it.
const ARGV_PROLOGUE = 'n=$#; while [ "$n" -gt 0 ]; do a=$1; shift; set -- "$@" "${a# }"; n=$((n-1)); done; '
  + 'WF_CORE_PATH=$PATH; if [ -n "$1" ]; then PATH="$1:$PATH"; export PATH; fi; shift; ';

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

// Base64 (as `hc exec --json` prints a program's output) to text, read as UTF-8.
// Invalid byte sequences advance one byte (`\ufffd`) so non-UTF-8 output never swallows neighboring delimiters.
function b64ToText(s) {
  const bytes = [];
  let buf = 0;
  let bits = 0;
  for (const ch of String(s || "")) {
    const v = B64.indexOf(ch);
    if (v < 0) continue;
    buf = ((buf << 6) | v) & 0xffffff;
    bits += 6;
    if (bits >= 8) { bits -= 8; bytes.push((buf >> bits) & 255); }
  }
  let out = "";
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    if (b < 0x80) { out += String.fromCharCode(b); i += 1; continue; }
    const n = b >= 0xf0 ? 4 : (b >= 0xe0 ? 3 : (b >= 0xc0 ? 2 : 0));
    let ok = n >= 2 && i + n <= bytes.length;
    let cp = b & (0xff >> (n + 1));
    for (let j = 1; ok && j < n; j++) {
      const c = bytes[i + j];
      if ((c & 0xc0) !== 0x80) ok = false;
      else cp = (cp << 6) | (c & 63);
    }
    const minCp = n === 2 ? 0x80 : (n === 3 ? 0x800 : 0x10000);
    if (!ok || cp < minCp || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      out += "\ufffd";
      i += 1;
    } else {
      out += String.fromCodePoint(cp);
      i += n;
    }
  }
  return out;
}

// Runs a program the way Herdr's terminals run it: through herdr-core (`hc exec`). Herdr itself
// keeps the environment it started with, but on Windows the core gives every program it starts
// the current user and system environment, so a tool installed a minute ago is found without
// restarting anything. Falls back to Herdr's own exec when hc can't be used. Rejects, like exec,
// when the program can't be started (`hc` writes `{ error: { kind: "spawn_failed" } }` to stderr).
async function sysExec(bin, args = [], options = {}) {
  const cwd = (options && options.cwd) || home();
  const timeoutMs = (options && options.timeout) || 30000;
  const secs = Math.min(600, Math.max(1, Math.ceil(timeoutMs / 1000)));
  let j = null;
  try {
    const r = await hc(["exec", "--json", "--cwd", cwd, "--timeout", String(secs), "--", bin, ...args.map(String)]);
    const raw = (r.stdout && r.stdout.trim()) || (r.stderr && r.stderr.trim()) || "";
    j = raw ? JSON.parse(raw) : null;
  } catch {
    j = null;
  }
  if (j && j.error) {
    if (j.error.kind === "spawn_failed") throw new Error(j.error.message || `cannot start ${bin}`);
    j = null;
  }
  if (!j || typeof j.stdout !== "string") return exec(bin, args, { cwd, timeout: timeoutMs });
  return {
    code: j.timed_out ? 124 : (typeof j.code === "number" ? j.code : 1),
    stdout: b64ToText(j.stdout),
    stderr: b64ToText(j.stderr),
  };
}

// True when "this computer" in Herdr runs native Windows shells and paths (false when Herdr is set to WSL).
function isHostWindows() {
  return !settings().wsl && /^[A-Za-z]:[\\/]/.test(home());
}

// POSIX sh snippet that prints the user's current login-shell PATH plus UNIX_EXTRA_PATH.
// Handles fish ($PATH is a list there) and non-POSIX login shells (e.g. nu -> falls back to /bin/sh -l),
// and discards profile greetings unless the __WF_PATH__ marker was actually printed.
const LOGIN_PATH_SH = 'sh_bin=${SHELL:-/bin/sh}; case "${sh_bin##*/}" in '
  + 'fish) p=$("$sh_bin" -l -c \'printf "\\n__WF_PATH__%s" (string join : $PATH)\' </dev/null 2>/dev/null);; '
  + 'sh|bash|zsh|dash|ksh) p=$("$sh_bin" -l -c \'printf "\\n__WF_PATH__%s" "$PATH"\' </dev/null 2>/dev/null);; '
  + '*) p=$(/bin/sh -l -c \'printf "\\n__WF_PATH__%s" "$PATH"\' </dev/null 2>/dev/null);; esac; '
  + 'case "$p" in *__WF_PATH__*) p=${p##*__WF_PATH__};; *) p="";; esac; '
  + 'for d in ' + UNIX_EXTRA_PATH.map((d) => `"${d}"`).join(" ")
  + '; do [ -d "$d" ] && p="$d${p:+:$p}"; done; printf "%s" "$p"';

// macOS/Linux (and WSL): the PATH a login shell has now, plus the folders installers use. herdr-core
// reads the login PATH once, when it starts, so after an install it can lag behind; this is what the
// checks use instead. "" on native Windows, where the core's own PATH is always current.
let freshPathPromise = null;
let cachedSh = null;
function freshPath(isWin) {
  if (isWin) return Promise.resolve("");
  if (!freshPathPromise) {
    freshPathPromise = (async () => {
      const r = await exec("sh", ["-c", LOGIN_PATH_SH], { cwd: home(), timeout: 10000 }).catch(() => null);
      return r && r.code === 0 ? String(r.stdout).trim() : "";
    })();
  }
  return freshPathPromise;
}
function forgetFreshPath() {
  freshPathPromise = null;
  cachedSh = null;
}

// Runs a POSIX sh script with its arguments ("$1"...): native sh on macOS/Linux/WSL, Git for Windows'
// bin/sh.exe on Windows (found through git when sh itself isn't on PATH).
async function runSh(script, args = [], options = undefined) {
  const isWin = isHostWindows();
  const argv = ["-c", ARGV_PROLOGUE + script, "wf", ...[await freshPath(isWin), ...args].map((a) => " " + String(a))];
  const tryExec = (bin) => sysExec(bin, argv, options);
  if (cachedSh) {
    try {
      return await tryExec(cachedSh);
    } catch {
      cachedSh = null;
    }
  }
  try {
    const r = await tryExec("sh");
    cachedSh = "sh";
    return r;
  } catch (err) {
    const git = await sysExec("git", ["--exec-path"]).catch(() => null);
    const out = (git && git.code === 0) ? git.stdout.trim().replace(/\\/g, "/") : "";
    const m = /^([A-Za-z]:\/.*)\/[^/]+\/libexec\/git-core\/?$/.exec(out);
    if (!m) throw err;
    for (const candidate of [`${m[1]}/bin/sh.exe`, `${m[1]}/usr/bin/sh.exe`]) {
      try {
        const r = await tryExec(candidate);
        cachedSh = candidate;
        return r;
      } catch { /* try next candidate */ }
    }
    throw err;
  }
}

const FALLBACK_AGENTS = [
  { key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: false },
  { key: "antigravity", name: "Antigravity", icon: "icons/antigravity.svg", tint: false },
  { key: "codex", name: "Codex", icon: "icons/codex.svg", tint: false },
];

// What the wizard remembers while a setup tab runs, so it reopens as the person left it.
const DRAFT_KEY = "workflow-studio.draft";
const DRAFT_MAX_AGE_MS = 2 * 60 * 60 * 1000;

const stop = (_e, cx) => cx.stop_propagation();

function S() {
  const b = Number(settings().ui_font_size) || 13;
  return { title: b + 2, section: b - 1, body: b, small: b - 1 };
}

function primaryBtn(id, label, t, enabled, onClick) {
  return h_flex().id(id).h(32).px(16).gap(6).flex_none().items_center().rounded(7)
    .bg(enabled ? t.solid : t.raised).border_1().border_color(enabled ? t.solid : t.border)
    .text_size(S().body).font_semibold().text_color(enabled ? t.solid_foreground : t.muted)
    .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).active((s) => s.opacity(0.72)).on_mouse_down("left", stop).on_click(onClick))
    .child(label);
}

function secondaryBtn(id, label, t, onClick, small = false) {
  return h_flex().id(id).h(small ? 24 : 30).px(small ? 9 : 12).gap(6).flex_none().items_center().rounded(6)
    .border_1().border_color(t.border).bg(t.chrome)
    .text_size(small ? S().small : S().body).text_color(t.foreground)
    .cursor_pointer().hover((s) => s.bg(t.hover)).active((s) => s.bg(t.selected))
    .on_mouse_down("left", stop).on_click(onClick).child(label);
}

export default class WorkflowStudio extends View {
  init(_props, cx) {
    this.role = (blockProps() && blockProps().role) ? blockProps().role : "dialog";
    if (this.role === "toggle") return;

    this.handle = cx.focus_handle();
    const h = home().replace(/\\/g, "/");
    // Files are written on this machine, so a remote space's folder is never a target.
    const active = spaces().find((s) => s.active && !s.machine);
    const initialDir = (active && active.folder && active.folder.replace(/\\/g, "/") !== h)
      ? active.folder
      : `${h}/Desktop/MyProject`;

    this.folderInput = InputState.new({ placeholder: "Select or enter a project directory…" });
    this.folderInput.set_value(initialDir);
    this.folderInput.on("change", (_e, cx) => {
      this.folder = this.folderInput.value();
      this.error = null;
      this.detectStack(cx, 400); // typing: wait for a pause before probing
      cx.notify();
    });
    this.folder = initialDir;

    this.installedAgents = [];
    this.selectableAgents = [];
    this.knownList = [];
    this.programMap = {};
    this.agentsPromise = null;
    this.pickedAgents = false;
    this.leadAgent = "claude";
    this.workerAgent = "claude";
    this.splitTiers = false;
    this.tierAgents = { t1: "claude", t2: "claude", t3: "claude" };

    // The stack follows the folder (see detectStack) until the person picks one; "general" needs no
    // toolchain. Standard is the default rigor: Strict's mutation testing and 100% coverage are opt-in.
    this.stack = "general";
    this.rigor = "Standard";
    // Where the stack came from: null (not probed yet) | { stack, found, stacks } | { manual: true }.
    this.stackOrigin = null;
    this.stackGen = 0;
    this.overwrite = false;
    this.authState = {}; // { [key]: "checking" | "ok" | "needs_login" | "not_installed" | "no_shell" }
    this.busy = false;
    this.busyText = "";
    this.error = null;
    this.update = { state: "idle", tag: null }; // idle | checking | current | available | error
    // Gate toolchain: keys being shown, and per key "ok" | "missing" | "old" | "unknown".
    this.tools = { keys: gateTools(this.stack, this.rigor), status: {}, checking: false, gen: 0 };
    // Per binary (gate tools and known agents): { found, core }. `core` is whether Herdr's
    // terminals find it too; only macOS/Linux/WSL can differ, until herdr-core refreshes its PATH.
    this.bins = {};
    this.coreRestart = { state: "idle" }; // idle | running

    if (checking()) return;

    forgetFreshPath(); // installs may have happened since the wizard last ran
    const draft = this.restoreDraft();
    this.restored = !!draft;

    this.handle.focus();
    this.agentsPromise = this.detectAgents(cx);
    if (this.stackOrigin && this.stackOrigin.manual) this.checkTools(cx);
    else this.detectStack(cx); // also runs checkTools once the stack is known
    if (draft && draft.autoVerify) {
      this.saveDraft(false);
      this.verifyAccounts(cx);
    }
  }

  // Restores the choices saved when a setup tab was opened (see runSetup). Returns the draft, or null.
  restoreDraft() {
    let d = null;
    try { d = shared(DRAFT_KEY); } catch { d = null; }
    if (!d || typeof d !== "object" || d.v !== 1 || !(Date.now() - Number(d.savedAt) < DRAFT_MAX_AGE_MS)) return null;
    const str = (x) => (typeof x === "string" && x ? x : null);
    if (str(d.folder)) {
      this.folder = d.folder;
      this.folderInput.set_value(d.folder);
    }
    this.leadAgent = str(d.leadAgent) || this.leadAgent;
    this.workerAgent = str(d.workerAgent) || this.workerAgent;
    this.splitTiers = !!d.splitTiers;
    const tiers = d.tierAgents || {};
    this.tierAgents = { t1: str(tiers.t1) || this.workerAgent, t2: str(tiers.t2) || this.workerAgent, t3: str(tiers.t3) || this.workerAgent };
    if (RIGORS.some(([k]) => k === d.rigor)) this.rigor = d.rigor;
    if (str(d.stack) && STACKS.some(([k]) => k === d.stack)) {
      this.stack = d.stack;
      this.stackOrigin = { manual: true };
    }
    this.overwrite = !!d.overwrite;
    return d;
  }

  saveDraft(autoVerify) {
    setShared(DRAFT_KEY, {
      v: 1,
      savedAt: Date.now(),
      folder: this.folder,
      leadAgent: this.leadAgent,
      workerAgent: this.workerAgent,
      splitTiers: this.splitTiers,
      tierAgents: { ...this.tierAgents },
      stack: this.stackOrigin && this.stackOrigin.manual ? this.stack : null,
      rigor: this.rigor,
      overwrite: this.overwrite,
      autoVerify: !!autoVerify,
    });
  }

  // Picks the stack from marker files at the folder's root (Cargo.toml, go.mod, package.json, ...).
  // Runs whenever the folder changes; the newest call wins, and picking a stack by hand overrides
  // it until the folder changes again. A folder that does not exist yet (a new project) gets "general".
  detectStack(cx, delayMs = 0) {
    const gen = ++this.stackGen;
    cx.spawn(async (cx) => {
      if (delayMs) await cx.sleep(delayMs);
      if (gen !== this.stackGen) return;
      let target = null;
      try { target = this.resolveTarget(this.folder); } catch { /* not a usable path yet */ }
      let found = [];
      if (target) {
        const markers = [...new Set(Object.values(STACK_MARKERS).flat())];
        const r = await runSh(STACK_PROBE_SH, [target, ...markers], { cwd: home(), timeout: 10000 }).catch(() => null);
        if (r && r.code === 0) found = String(r.stdout).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      }
      if (gen !== this.stackGen) return;
      const origin = stackFromMarkers(found);
      this.stackOrigin = origin;
      const changed = origin.stack !== this.stack;
      this.stack = origin.stack;
      if (changed || this.tools.gen === 0) this.checkTools(cx);
      else cx.notify();
    });
  }

  pickStack(key, cx) {
    this.stackGen++; // a probe still in flight must not undo the pick
    this.stackOrigin = { manual: true };
    this.stack = key;
    this.checkTools(cx);
  }

  stackNote() {
    const o = this.stackOrigin;
    if (!o) return "Looking at the project folder…";
    if (o.manual) return "Chosen by you. Change the folder to detect it again.";
    const label = (k) => (STACKS.find(([key]) => key === k) || [k, k])[1];
    if (o.stacks.length > 1) {
      return `Several stacks at the root (${o.found.join(", ")}): General, so the lead sets up the gates.`;
    }
    if (o.stack === "general") return "No project files yet: General. The lead sets up the gates once there is code.";
    return `Detected ${label(o.stack)} from ${o.found.filter((f) => STACK_MARKERS[o.stack].includes(f)).join(", ")}.`;
  }

  rigorNote() {
    return (RIGORS.find(([k]) => k === this.rigor) || [])[2] || "";
  }

  agentBin(k) {
    if (AGENT_INSTALLERS[k]) return AGENT_INSTALLERS[k].bin;
    const prog = this.programMap[k];
    return (prog && Array.isArray(prog.run) && prog.run[0]) ? prog.run[0] : null;
  }

  // Rebuilds installedAgents and selectableAgents from Herdr's knownAgents() list overlaid with
  // our live PATH probe (`this.bins`), so a CLI installed moments ago shows up immediately.
  syncAgentsFromBins(allowAutoPick = false) {
    const featured = ["claude", "antigravity", "codex"];
    const baseList = this.knownList.length > 0 ? this.knownList : [];
    const installed = baseList.filter((a) => !this.agentMissing(a.key));
    for (const fk of featured) {
      if (!installed.some((x) => x.key === fk)) {
        const b = this.bins[AGENT_INSTALLERS[fk].bin];
        if (b && b.found) {
          const entry = this.programMap[fk] || {
            key: fk, name: AGENT_INSTALLERS[fk].label, icon: `icons/${fk}.svg`, tint: false,
            installed: true, run: fk === "codex" ? ["codex", "--no-daemon"] : [AGENT_INSTALLERS[fk].bin],
          };
          installed.push(entry);
        }
      }
    }
    const shown = [...installed];
    for (const fk of featured) {
      if (!shown.some((x) => x.key === fk)) {
        const known = this.programMap[fk];
        if (known) shown.push(known);
        else shown.push({ key: fk, name: AGENT_INSTALLERS[fk] ? AGENT_INSTALLERS[fk].label : fk, icon: `icons/${fk}.svg`, tint: false, installed: false, run: fk === "codex" ? ["codex", "--no-daemon"] : [fk] });
      }
    }
    this.selectableAgents = shown;
    this.installedAgents = installed;

    const keys = installed.map((a) => a.key);
    if (allowAutoPick && keys.length > 0 && !this.restored && !this.pickedAgents) {
      const prefLead = keys.includes("antigravity") ? "antigravity"
        : (keys.includes("gemini") ? "gemini" : keys[0]);
      const prefWorker = keys.includes("claude") ? "claude" : keys[0];
      this.leadAgent = prefLead;
      this.workerAgent = prefWorker;
      this.tierAgents = { t1: prefWorker, t2: prefWorker, t3: prefWorker };
    }
  }

  // Looks up the tools the generated justfile needs for the chosen stack and rigor, and every known
  // agent CLI, in one sh call. It reads the PATH as it is now (see runSh), so a tool or agent
  // installed a minute ago is found without restarting Herdr.
  checkTools(cx) {
    const keys = gateTools(this.stack, this.rigor);
    const gen = this.tools.gen + 1;
    this.tools = { keys, status: {}, checking: true, gen };
    cx.notify();
    cx.spawn(async (cx) => {
      if (this.agentsPromise) await this.agentsPromise;
      const agentBins = [
        ...Object.values(AGENT_INSTALLERS).map((a) => a.bin),
        ...Object.values(this.programMap).map((a) => (a && Array.isArray(a.run) ? a.run[0] : null)).filter(Boolean),
      ];
      const status = {};
      const bins = {};
      const probeBins = [...new Set([...keys.map((k) => GATE_TOOLS[k].bin), ...agentBins])];
      try {
        const r = await runSh(TOOL_PROBE_SH, probeBins, { cwd: home(), timeout: 20000 })
          .catch((err) => (this.isWindows() ? this.probeToolsWithoutSh(probeBins) : Promise.reject(err)));
        let justVersion = null;
        for (const line of String(r.stdout).split(/\r?\n/)) {
          const [name, value = "", core] = line.split("\t");
          if (name === "just-version") {
            const m = /(\d+)\.(\d+)\.(\d+)/.exec(value);
            justVersion = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
          } else if (name) {
            const found = value.trim() === "1";
            bins[name] = { found, core: core === undefined ? found : core.trim() === "1" };
          }
        }
        for (const k of keys) status[k] = bins[GATE_TOOLS[k].bin] && bins[GATE_TOOLS[k].bin].found ? "ok" : "missing";
        if (status.just === "ok" && justVersion && compareVersions(justVersion, JUST_MIN_VERSION) < 0) status.just = "old";
      } catch {
        for (const k of keys) status[k] = "unknown";
      }
      if (gen !== this.tools.gen) return; // stack or rigor changed meanwhile; a newer check is running
      this.tools = { keys, status, checking: false, gen };
      this.bins = bins;
      this.syncAgentsFromBins(true);
      cx.notify();
    });
  }

  // "Re-check": reads the PATH and Herdr's agent list again before looking.
  recheck(cx) {
    for (const [k, v] of Object.entries(this.authState)) {
      if (v === "not_installed" || v === "no_shell") delete this.authState[k];
    }
    forgetFreshPath();
    this.agentsPromise = this.detectAgents(cx);
    this.checkTools(cx);
  }

  // Windows without Git has no sh to run TOOL_PROBE_SH, so look the tools up with where.exe in
  // parallel and answer in the same format. This is how a missing Git shows up as missing, with its install.
  async probeToolsWithoutSh(bins) {
    const entries = await Promise.all(bins.map(async (bin) => {
      const r = await sysExec("where.exe", [bin]).catch(() => null);
      return [bin, Boolean(r && r.code === 0)];
    }));
    const lines = entries.map(([bin, ok]) => `${bin}\t${ok ? 1 : 0}`);
    const hasJust = entries.some(([bin, ok]) => bin === "just" && ok);
    const jv = hasJust ? await sysExec("just", ["--version"]).catch(() => null) : null;
    lines.push(`just-version\t${jv && jv.code === 0 ? String(jv.stdout).split(/\r?\n/)[0] : ""}`);
    return { code: 0, stdout: lines.join("\n") + "\n", stderr: "" };
  }

  missingTools() {
    return this.tools.keys.filter((k) => this.tools.status[k] === "missing" || this.tools.status[k] === "old");
  }

  // Missing tools that have a one-line install on this platform.
  installableTools() {
    const isWin = this.isWindows();
    return this.missingTools().filter((k) => (isWin ? GATE_TOOLS[k].win : GATE_TOOLS[k].unix));
  }

  // The chosen agents (lead and every tier), each once.
  chosenAgents() {
    const roles = this.activeRoles();
    return [...new Set([roles.lead, roles.t1, roles.t2, roles.t3])];
  }

  // True when the agent's CLI is known to be missing: from Verify Sign-In, else from the live PATH
  // check, else from Herdr's own (cached) agent list.
  agentMissing(k) {
    const auth = this.authState[k];
    if (auth === "not_installed") return true;
    if (auth === "ok" || auth === "needs_login") return false;
    const bin = this.agentBin(k);
    if (bin && this.bins[bin]) return !this.bins[bin].found;
    const prog = this.programMap[k];
    return prog ? prog.installed === false : false;
  }

  // What one "Install everything" tab would do now: the missing gate tools that have a one-line
  // install, the chosen agents that are missing, and sign-ins for those and any chosen agent that needs one.
  setupItems() {
    const tools = this.tools.checking ? [] : this.installableTools();
    const chosen = this.chosenAgents();
    const install = chosen.filter((k) => AGENT_INSTALLERS[k] && this.agentMissing(k));
    const signIn = [...install, ...chosen.filter((k) => !install.includes(k) && this.authState[k] === "needs_login")];
    return { tools, install, signIn };
  }

  // Opens a tab on *this* computer (never on a selected remote SSH space) starting in `folder`
  // (default: home, so interactive sign-ins don't hit project rules or folder-trust prompts).
  openLocalTab(name, argv, folder = home()) {
    const local = spaces().find((s) => s.active && !s.machine) || spaces().find((s) => !s.machine);
    if (local) {
      if (!local.active) run("space.select", { id: local.id });
      run("tab.new", { space: local.id, name, folder, argv });
    } else {
      run("space.new", { machine: "", folder, tab: name, argv });
    }
  }

  // Runs installs and sign-ins in a tab of their own, where the output (and any winget, brew or
  // browser prompt) stays visible. The wizard remembers its choices first: the tab reopens it at the
  // end, and it then checks the PATH again and verifies sign-ins without a Herdr restart.
  // Runs in an explicit shell: the tab's default shell may be Windows PowerShell 5.1, which rejects `&&`.
  runSetup(items, tabName) {
    const isWin = this.isWindows();
    const script = setupScript(items, isWin, this.programMap);
    if (!script) {
      notify({ title: "Nothing to run", body: "Workflow Studio couldn't work out a command for this step. Run it yourself in a terminal, then click Re-check.", level: "warning" });
      return;
    }
    const argv = isWin
      ? ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", psEncodedCommand(script)]
      : ["sh", "-c", script];
    this.saveDraft(true);
    this.openLocalTab(tabName, argv);
    this.close();
  }

  installMissingTools() {
    this.runSetup({ tools: this.installableTools() }, "install-gate-tools");
  }

  // Tools and agents installed after herdr-core started that its terminals don't find yet (macOS/Linux/WSL).
  staleForCore() {
    if (this.isWindows()) return [];
    const names = [];
    for (const k of this.tools.keys) {
      const b = this.bins[GATE_TOOLS[k].bin];
      if (b && b.found && !b.core) names.push(GATE_TOOLS[k].label);
    }
    for (const k of this.chosenAgents()) {
      const bin = this.agentBin(k);
      const b = bin && this.bins[bin];
      if (b && b.found && !b.core) names.push(displayNameForAgent(k, this.programMap));
    }
    return [...new Set(names)];
  }

  // Refreshes herdr-core's environment with `hc server restart --fresh` from a shell outside Herdr's
  // terminals, so new terminals pick up the login PATH while running terminals stay alive.
  restartCore(cx) {
    if (this.coreRestart.state === "running") return;
    this.coreRestart = { state: "running" };
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const script = 'p=$(' + LOGIN_PATH_SH + '); '
          + 'if [ -n "$p" ]; then PATH="$p:$PATH"; export PATH; fi; '
          + 'unset HC_TERMINAL_ID; hc server restart --fresh';
        const r = await exec("sh", ["-c", script], { cwd: home(), timeout: 30000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || `hc exited ${r.code}`).trim());
      } catch (e) {
        notify({ title: "Couldn't refresh herdr-core's PATH", body: String((e && e.message) ? e.message : e).slice(0, 300), level: "warning" });
      }
      this.coreRestart = { state: "idle" };
      this.recheck(cx);
    });
  }

  // Resolves (never rejects) once Herdr's agent list is in. cx.spawn returns a Task, not a
  // Promise, so checkTools waits on this promise instead.
  detectAgents(cx) {
    return new Promise((resolve) => {
      cx.spawn(async (cx) => {
        try {
          const list = (await knownAgents()) || [];
          const map = {};
          for (const a of list) map[a.key] = a;
          this.knownList = list;
          this.programMap = map;
          this.syncAgentsFromBins(true);
          cx.notify();
        } catch {
          // Keep safe defaults
        } finally {
          resolve();
        }
      });
    });
  }

  activeRoles() {
    if (this.splitTiers) {
      return {
        lead: this.leadAgent,
        t1: this.tierAgents.t1,
        t2: this.tierAgents.t2,
        t3: this.tierAgents.t3,
      };
    }
    return {
      lead: this.leadAgent,
      t1: this.workerAgent,
      t2: this.workerAgent,
      t3: this.workerAgent,
    };
  }

  // Platform of the GUI window (for shortcut labels like Cmd vs Ctrl).
  windowPlatform() {
    const plat = appWindow() ? appWindow().platform : null;
    if (plat) return plat;
    if (/^[A-Za-z]:[\\/]/.test(home())) return "windows";
    return /^\/Users\//.test(home()) ? "macos" : "linux";
  }

  // Platform of "this computer" where shells, files and herdr-core run (Linux when Herdr uses WSL).
  platform() {
    if (settings().wsl) return "linux";
    return this.windowPlatform();
  }

  isWindows() {
    return isHostWindows();
  }

  // Windows and macOS (APFS/HFS+ defaults) compare paths without regard to case.
  samePath(a, b) {
    return this.platform() === "linux" ? a === b : a.toLowerCase() === b.toLowerCase();
  }

  close() {
    const id = blockProps() ? blockProps().overlay : null;
    if (id) closeOverlay(id);
    else run("overlay.close", {});
  }

  browseFolder(cx) {
    cx.spawn(async (cx) => {
      const picked = await pickFolder({ prompt: "Select Project Folder" }).catch(() => null);
      if (picked) {
        this.folder = picked;
        this.folderInput.set_value(picked);
        this.error = null;
        this.detectStack(cx);
        cx.notify();
      }
    });
  }

  verifyAccounts(cx) {
    const roles = this.activeRoles();
    const unique = [...new Set([roles.lead, roles.t1, roles.t2, roles.t3])];
    for (const k of unique) this.authState[k] = "checking";
    cx.notify();

    cx.spawn(async (cx) => {
      // Every check below runs under sh. Without one (Windows without Git) no answer means anything.
      const shOk = await runSh("exit 0").then((r) => r.code === 0).catch(() => false);
      if (!shOk) {
        for (const k of unique) this.authState[k] = "no_shell";
        cx.notify();
        return;
      }
      await Promise.all(unique.map(async (k) => {
        try {
          // An agent the wizard can install is checked for its binary first, so a missing one
          // offers Install rather than a Sign in that cannot work.
          const inst = AGENT_INSTALLERS[k];
          if (inst && (await runSh('command -v "$1" >/dev/null 2>&1', [inst.bin])).code !== 0) {
            this.authState[k] = "not_installed";
          } else if (k === "claude") {
            const r = await runSh("claude auth status --json 2>/dev/null", [], { cwd: home() });
            const ok = r.code === 0 && !/"loggedIn"\s*:\s*false/.test(r.stdout);
            this.authState[k] = ok ? "ok" : "needs_login";
          } else if (k === "codex") {
            const r = await runSh("codex login status >/dev/null 2>&1");
            this.authState[k] = r.code === 0 ? "ok" : "needs_login";
          } else if (k === "antigravity" || k === "agy") {
            // `agy usage --json` checks signed-in quota against the backend in ~2s using zero tokens.
            // Fall back to a one-line print prompt only on older builds without `usage` (exit 2).
            const u = await runSh("agy usage --json >/dev/null", [], { cwd: home(), timeout: 20000 });
            if (u.code === 0) {
              this.authState[k] = "ok";
            } else if (u.code === 2 && /unexpected argument/i.test(u.stderr)) {
              const r = await runSh('agy -p "Reply OK" >/dev/null 2>&1', [], { cwd: home(), timeout: 90000 });
              this.authState[k] = r.code === 0 ? "ok" : "needs_login";
            } else {
              this.authState[k] = "needs_login";
            }
          } else if (k === "gemini") {
            // A one-shot live prompt (costs a few tokens). Run from home so no project's
            // GEMINI.md or folder-trust prompt is involved; allow a slow first start.
            const r = await runSh('gemini -p "Reply OK" >/dev/null 2>&1', [], { cwd: home(), timeout: 90000 });
            this.authState[k] = r.code === 0 ? "ok" : "needs_login";
          } else {
            const prog = this.programMap[k];
            const bin = (prog && prog.run && prog.run[0]) ? prog.run[0] : k;
            const r = await runSh('command -v "$1" >/dev/null 2>&1', [bin]);
            this.authState[k] = r.code === 0 ? "ok" : "not_installed";
          }
        } catch {
          this.authState[k] = "needs_login";
        }
        cx.notify();
      }));
    });
  }

  openSignInTab(agentKey) {
    this.runSetup({ signIn: [agentKey] }, `login-${agentKey}`);
  }

  // Installs the agent CLI with its vendor's own installer, then signs in.
  openInstallTab(agentKey) {
    this.runSetup({ install: [agentKey], signIn: [agentKey] }, `install-${agentKey}`);
  }

  // Asks GitHub (through git, which the workflow needs anyway) for the release tags.
  checkForUpdates(cx) {
    if (this.update.state === "checking") return;
    this.update = { state: "checking", tag: null };
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await sysExec("git", ["-c", "credential.interactive=never", "ls-remote", "--tags", "--refs",
          `https://github.com/${UPDATE_REPO}.git`], { cwd: home(), timeout: 20000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || `git exited ${r.code}`).trim());
        const tag = latestReleaseTag(r.stdout);
        if (!tag) throw new Error("No release tags found.");
        const newer = compareVersions(versionParts(tag), versionParts(MOD_VERSION)) > 0;
        this.update = { state: newer ? "available" : "current", tag };
      } catch (e) {
        this.update = { state: "error", tag: null };
        notify({ title: "Update check failed", body: String((e && e.message) ? e.message : e).slice(0, 300), level: "warning" });
      }
      cx.notify();
    });
  }

  // Runs the release's installer in its own tab, where its output stays readable; it replaces this
  // mod's files (Herdr reloads them) and reopens the wizard with the person's draft restored.
  installUpdate() {
    const tag = this.update.tag;
    if (this.update.state !== "available" || !tag) return;
    this.saveDraft(false);
    this.openLocalTab(`update-workflow-studio-${tag}`, updateArgv(tag, this.isWindows()));
    this.close();
  }

  renderUpdateControl(t) {
    const u = this.update;
    if (u.state === "checking") {
      return h_flex().h(24).px(9).flex_none().items_center().rounded(6).border_1().border_color(t.border)
        .text_size(S().small).text_color(t.muted).child("Checking…");
    }
    if (u.state === "available") {
      return h_flex().id("install-update").h(24).px(9).gap(5).flex_none().items_center().rounded(6)
        .bg(t.solid).border_1().border_color(t.solid).text_size(S().small).font_semibold().text_color(t.solid_foreground)
        .cursor_pointer().hover((s) => s.opacity(0.88)).active((s) => s.opacity(0.72))
        .on_mouse_down("left", stop).on_click(() => this.installUpdate())
        .child(`Update to ${u.tag} →`);
    }
    const label = u.state === "current" ? "Up to date" : (u.state === "error" ? "Retry update check" : "Check for updates");
    return secondaryBtn("check-updates", label, t, (_e, cx) => this.checkForUpdates(cx), true);
  }

  // Validates the folder field: an absolute local path that is not the home folder or a drive root.
  // Returns the normalized path (forward slashes, no trailing slash) or throws a user-facing Error.
  resolveTarget(raw) {
    const h = home().replace(/\\/g, "/").replace(/\/+$/, "");
    let p = String(raw || "").trim().replace(/\\/g, "/");
    if (p === "~" || p.startsWith("~/")) p = h + p.slice(1);
    p = p.replace(/\/+$/, "");
    if (!p) throw new Error("Choose a target project folder first.");
    const absolute = this.isWindows() ? /^[A-Za-z]:\//.test(p) : p.startsWith("/");
    if (!absolute || /(^|\/)\.\.?(\/|$)/.test(p)) {
      throw new Error(`Use an absolute folder path without '.' or '..' segments (got '${raw}').`);
    }
    if (this.samePath(p, h) || /^(?:[A-Za-z]:)?$/.test(p)) {
      throw new Error("Pick a project folder, not your home folder or a drive root.");
    }
    return p;
  }

  bootstrapProject(cx) {
    if (this.busy) return;
    let normTarget;
    try {
      normTarget = this.resolveTarget(this.folder);
    } catch (e) {
      this.error = e.message;
      cx.notify();
      return;
    }

    this.busy = true;
    this.busyText = "Configuring Herdr templates & project files…";
    this.error = null;
    cx.notify();

    const isWin = this.isWindows();
    const roles = this.activeRoles();
    // This project's own template names: Herdr's template folder is shared by every project.
    const tplNames = templateNames(templatePrefix(normTarget, this.platform() !== "linux"));
    const folderLabel = (normTarget.split("/").filter(Boolean).pop() || "").replace(/[^A-Za-z0-9 ._-]+/g, "-");
    const herdrTpls = buildHerdrTemplates(roles, this.programMap, tplNames, folderLabel);
    const overwrite = this.overwrite;
    const same = (a, b) => this.samePath(a, b);

    cx.spawn(async (cx) => {
      const sh = async (script, args, what) => {
        const r = await runSh(script, args);
        if (r.code !== 0) throw new Error(`${what}: ${(r.stderr || r.stdout || "exit " + r.code).trim()}`);
        return r;
      };
      try {
        // 0. Every step below runs under sh, which Windows gets from Git for Windows.
        if (!(await runSh("exit 0").then((r) => r.code === 0).catch(() => false))) {
          throw new Error("Workflow Studio needs Git, which brings the shell it sets projects up with. "
            + "Click Install Git at the top of this window, then Launch again.");
        }
        // 1. Inspect the target first: an existing repo keeps its base branch, and a folder nested
        //    inside another repo is refused (`../wt-<id>` worktrees would land inside that repo).
        const probe = (await sh(GIT_PROBE_SH, [normTarget], "Inspecting the folder")).stdout;
        let baseBranch = "main";
        if (probe) {
          const [kind, top, branch] = probe.split("\t");
          if (kind !== "root") {
            throw new Error(`This folder is inside the Git repository at ${top}. Choose that repository's root, or a folder outside any repository.`);
          }
          baseBranch = branch || "main";
        }
        const { files: allProjectFiles, obsoleteFiles, gitignore } = buildProjectFiles({
          stack: this.stack,
          rigor: this.rigor,
          roles,
          programMap: this.programMap,
          isWindows: isWin,
          baseBranch,
          templates: tplNames,
        });

        // 2. On Windows, ensure Git's bin/ (POSIX sh.exe) is on the User PATH for the generated justfile.
        if (isWin) {
          await sysExec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ADD_GIT_SH_TO_USER_PATH_PS]).catch(() => null);
        }

        // 3. This project's Herdr Core templates + config.toml. A differing template is kept as *.bak.
        //    The shared pre-0.1.7 ones (lead, impl-t1..t3) are left alone: older projects dispatch to them.
        const h = home().replace(/\\/g, "/");
        const coreDir = (await runSh(CORE_DIR_SH, [isWin ? "win" : "unix"]).catch(() => null))?.stdout?.trim()
          || (isWin ? `${h}/AppData/Roaming/herdr-core` : `${h}/.config/herdr-core`);
        for (const [name, content] of Object.entries(herdrTpls)) {
          await sh(WRITE_FILE_SH, [`${coreDir}/templates/${name}`, content, "1"], `Writing template ${name}`);
        }
        await sh(WRITE_FILE_SH, [`${coreDir}/config.toml`, "draft_wait = 5\nrestore_screen = true\n", "0"], "Writing herdr-core config.toml");
        // Confirm hc reads the folder we wrote (it is the one that launches workers).
        const wantLead = (/^command: (.*)$/m.exec(herdrTpls[tplNames.lead + ".md"]) || [])[1];
        const seen = await hc(["templates", "--json"]).then((r) => JSON.parse(r.stdout)).catch(() => null);
        const seenLead = seen && Array.isArray(seen.templates) ? seen.templates.find((x) => x.name === tplNames.lead) : null;
        const templateWarning = seenLead && seenLead.command === wantLead ? ""
          : ` · Check 'hc templates': templates were written to ${coreDir}/templates`;

        // 4. Project workflow files. Existing files are kept unless Overwrite is on; then a differing
        //    file is backed up to *.bak first, and only vendor files this wizard wrote are retired.
        for (const [relPath, content] of Object.entries(allProjectFiles)) {
          await sh(WRITE_FILE_SH, [`${normTarget}/${relPath}`, content, overwrite ? "1" : "0"], `Writing ${relPath}`);
        }
        if (overwrite) {
          for (const rel of obsoleteFiles) {
            await runSh(RETIRE_FILE_SH, [`${normTarget}/${rel}`, GENERATED_MARKER]).catch(() => null);
          }
        }
        await sh(MERGE_GITIGNORE_SH, [`${normTarget}/.gitignore`, ...gitignore], "Updating .gitignore");
        await sh(WRITE_FILE_SH, [`${normTarget}/.tasks/STATUS.md`, STATUS_LEDGER_MD, "0"], "Writing .tasks/STATUS.md");
        // Kept (not overwritten) protocol files from before per-project templates still name the shared ones.
        const stale = !overwrite
          && (await runSh(MENTIONS_SH, [`${normTarget}/ORCHESTRATOR.md`, tplNames.t2]).catch(() => null))?.code === 3;
        const staleWarning = stale ? " · Turn on Overwrite and relaunch: this project's ORCHESTRATOR.md still dispatches to the shared impl-t* templates" : "";

        // 5. Git baseline so `git worktree add` works at once (new or empty repos only).
        this.busyText = "Initializing Git baseline…";
        cx.notify();
        await sh(GIT_BASELINE_SH, [normTarget, baseBranch, ...Object.keys(allProjectFiles), ".gitignore"], "Git baseline");

        // 6. Open or focus the Space (local spaces only) with the chosen `lead` Orchestrator.
        const target = normTarget;
        const leaf = normTarget.split("/").filter(Boolean).pop() || "project";
        const spaceName = leaf.toLowerCase().replace(/[^a-z0-9_-]/g, "-");
        const existing = spaces().find((sp) => !sp.machine && sp.folder
          && same(sp.folder.replace(/\\/g, "/").replace(/\/+$/, ""), normTarget));
        const leadProg = this.programMap[roles.lead];
        // Herdr appends `task` to argv as a bare argument. Antigravity rejects that ("unexpected
        // argument") and takes a starting prompt only through -i, so it gets the prompt in argv.
        let leadArgv = leadArgvForAgent(roles.lead, leadProg ? leadProg.run : null);
        let leadTask = BOOT_PROMPT;
        if (leadArgv[0] === "agy") {
          leadArgv = [...leadArgv, "-i", BOOT_PROMPT];
          leadTask = undefined;
        }
        const leadTab = { argv: leadArgv, ...(leadTask ? { task: leadTask } : {}) };

        if (existing) {
          run("space.select", { id: existing.id });
          run("tab.new", { space: existing.id, name: "lead", folder: target, ...leadTab });
        } else {
          run("space.new", { name: spaceName, machine: "", folder: target, tab: "lead", ...leadTab });
        }

        const leadName = displayNameForAgent(roles.lead, this.programMap);
        const workerNames = [...new Set([roles.t1, roles.t2, roles.t3])]
          .map((k) => displayNameForAgent(k, this.programMap)).join(", ");
        const missing = this.missingTools().map((k) => GATE_TOOLS[k].label);
        const toolWarning = missing.length ? ` · Gates need: ${missing.join(", ")}` : "";
        notify({
          title: `Space '${spaceName}' launched`,
          body: `Lead: ${leadName} · Workers: ${workerNames} · ${this.stack.toUpperCase()} (${this.rigor}) · Templates: ${tplNames.lead.replace(/-lead$/, "")}-*${templateWarning}${staleWarning}${toolWarning}`,
          level: templateWarning || staleWarning || toolWarning ? "warning" : "success",
        });
        this.busy = false;
        setShared(DRAFT_KEY, null); // set up: nothing left to come back to
        this.close();
      } catch (e) {
        this.busy = false;
        this.error = String((e && e.message) ? e.message : e);
        cx.notify();
      }
    });
  }

  renderToggle() {
    const t = theme();
    return h_flex().size_full().pl(10).items_center().bg(t.chrome)
      .child(h_flex().id("open-workflow-studio").h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(t.chrome).text_color(t.muted).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).active((s) => s.bg(t.selected))
        .on_mouse_down("left", stop)
        .on_click(() => openOverlay({ mod: "workflow-studio", kind: "dialog", width: 720, height: 650 }))
        .child(svg("mods/workflow-studio/mark.svg").size(14).flex_none().text_color(t.accent))
        .child("workflow"));
  }

  renderAgentIcon(t, prog, size = 15) {
    if (!prog || !prog.icon) return svg("icons/agent.svg").size(size).flex_none().text_color(t.muted);
    return prog.tint
      ? svg(prog.icon).size(size).flex_none().text_color(t.foreground)
      : image(prog.icon).w(size).h(size).flex_none();
  }

  // Renders clickable cards for installed agents + featured engines (Claude, Antigravity, Codex)
  renderAgentPicker(t, idPrefix, selectedKey, onPick) {
    const s = S();
    const list = this.selectableAgents.length > 0 ? this.selectableAgents : FALLBACK_AGENTS;

    return h_flex().gap(6).flex_wrap().children(list.map((prog) => {
      const on = selectedKey === prog.key;
      const missing = this.agentMissing(prog.key);
      return h_flex().id(`${idPrefix}-${prog.key}`).h(34).px(11).gap(7).items_center().rounded(7).cursor_pointer()
        .border_1().border_color(on ? t.accent : t.border).bg(on ? t.selected : t.chrome)
        .hover((st) => st.bg(on ? t.selected : t.hover)).on_mouse_down("left", stop)
        .on_click((_e, cx) => onPick(prog.key, cx))
        .child(this.renderAgentIcon(t, prog, 15))
        .child(div().text_size(s.body).when(on, (el) => el.font_semibold()).text_color(missing && !on ? t.muted : t.foreground).child(prog.name))
        .when(missing, (el) => el.child(div().text_size(s.small - 1).text_color(t.muted).child("(not installed)")));
    }));
  }

  agentStatusChip(t, key) {
    const prog = this.programMap[key] || FALLBACK_AGENTS.find((a) => a.key === key);
    const auth = this.authState[key];
    const missing = this.agentMissing(key);
    const noShell = auth === "no_shell";
    const dotColor = missing ? t.ansi1 : (auth === "ok" ? t.ansi2 : (auth === "needs_login" || noShell ? t.blocked : t.ansi2));
    const statusText = missing ? "not installed"
      : (noShell ? "install Git first (top of this window)"
        : (auth === "checking" ? "verifying…" : (auth === "ok" ? "verified" : (auth === "needs_login" ? "sign-in required" : "installed"))));

    return h_flex().id(`acct-${key}`).h(32).px(10).gap(7).items_center().rounded(6).border_1().border_color(t.border).bg(t.chrome)
      .child(div().w(7).h(7).rounded_full().bg(dotColor))
      .child(this.renderAgentIcon(t, prog, 14))
      .child(div().font_semibold().text_size(S().small).child(displayNameForAgent(key, this.programMap)))
      .child(div().text_size(S().small).text_color(missing ? t.ansi1 : (auth === "needs_login" ? t.blocked : t.muted)).child(`· ${statusText}`))
      .when(auth === "needs_login", (el) => el.child(secondaryBtn(`login-${key}`, "Sign in →", t, () => this.openSignInTab(key), true)))
      .when(missing && !!AGENT_INSTALLERS[key], (el) => el.child(secondaryBtn(`install-${key}`, "Install & sign in →", t, () => this.openInstallTab(key), true)));
  }

  toolChip(t, key) {
    const st = this.tools.checking ? "checking" : (this.tools.status[key] || "unknown");
    const bad = st === "missing" || st === "old";
    const dotColor = st === "ok" ? t.ansi2 : (st === "missing" ? t.ansi1 : (st === "old" ? t.blocked : t.muted));
    const text = { ok: "found", missing: "missing", old: "too old", checking: "checking…", unknown: "not checked" }[st];
    return h_flex().id(`tool-${key}`).h(28).px(9).gap(6).items_center().rounded(6).border_1().border_color(t.border).bg(t.chrome)
      .child(div().w(7).h(7).rounded_full().bg(dotColor))
      .child(div().font_semibold().text_size(S().small).child(GATE_TOOLS[key].label))
      .child(div().text_size(S().small).text_color(bad ? (st === "old" ? t.blocked : t.ansi1) : t.muted).child(`· ${text}`));
  }

  renderToolchain(t, section) {
    const s = S();
    const missing = this.tools.checking ? [] : this.missingTools();
    const installable = this.tools.checking ? [] : this.installableTools();
    const isWin = this.isWindows();
    const manual = missing.filter((k) => !(isWin ? GATE_TOOLS[k].win : GATE_TOOLS[k].unix));
    const summary = this.tools.checking ? "Checking the tools this project's gates run…"
      : (missing.length === 0 ? "Everything the generated justfile runs is on your PATH."
        : "Missing tools make `just check` / `just cov` fail. You can still launch and install them later.");
    const notes = [
      ...manual.map((k) => `${GATE_TOOLS[k].label}: ${GATE_TOOLS[k].hint}`),
      ...(missing.length ? ["Installed one yourself? Click Re-check: no need to restart Herdr."] : []),
    ];
    return v_flex().gap(6)
      .child(h_flex().justify_between().items_center()
        .child(section("7 · GATE TOOLCHAIN"))
        .child(h_flex().gap(6).items_center()
          .children([
            installable.length ? h_flex().id("install-tools").h(24).px(9).gap(5).flex_none().items_center().rounded(6)
              .bg(t.solid).border_1().border_color(t.solid).text_size(s.small).font_semibold().text_color(t.solid_foreground)
              .cursor_pointer().hover((st) => st.opacity(0.88)).active((st) => st.opacity(0.72))
              .on_mouse_down("left", stop).on_click(() => this.installMissingTools())
              .child(`Install ${installable.length} missing →`) : null,
            secondaryBtn("recheck-tools", "Re-check", t, (_e, cx) => this.recheck(cx), true),
          ].filter(Boolean))))
      .child(div().text_size(s.small).text_color(t.muted).child(summary))
      .child(h_flex().gap(6).flex_wrap().children(this.tools.keys.map((k) => this.toolChip(t, k))))
      .children(notes.map((n) => div().text_size(s.small).text_color(t.muted).child(`• ${n}`)));
  }

  // The top of the body: what still has to happen before Launch, with one button that does it all.
  // On Windows a missing Git comes first, because every check and Launch run with the shell it brings.
  renderSetupBanner(t) {
    const s = S();
    if (this.tools.checking && !Object.keys(this.tools.status).length) return null;
    const isWin = this.isWindows();
    const items = this.setupItems();
    const label = (k) => (AGENT_INSTALLERS[k] ? AGENT_INSTALLERS[k].label : displayNameForAgent(k, this.programMap));
    const needsLogin = items.signIn.filter((k) => !items.install.includes(k));
    const missingAgentsNoInstaller = this.chosenAgents().filter((k) => !AGENT_INSTALLERS[k] && this.agentMissing(k));
    const stale = this.staleForCore();
    const rows = [];

    if (items.tools.length + items.install.length + needsLogin.length > 0) {
      const gitFirst = isWin && items.tools.includes("git");
      const parts = [
        ...items.tools.map((k) => GATE_TOOLS[k].label),
        ...items.install.map(label),
      ];
      const detail = gitFirst
        ? "Workflow Studio checks sign-ins and sets projects up with the shell Git for Windows brings, so Git comes first. "
          + "One tab installs everything below, then this window comes back on its own."
        : "One tab does it all, then this window comes back on its own. No Herdr restart needed.";
      const what = [
        parts.length ? `Install: ${parts.join(", ")}` : null,
        needsLogin.length ? `Sign in: ${needsLogin.map(label).join(", ")}` : null,
      ].filter(Boolean).join(" · ");
      const button = gitFirst ? "Install Git & the rest →" : (parts.length ? "Install everything →" : "Sign in →");
      rows.push(v_flex().gap(5).p(10).rounded(7).border_1().border_color(gitFirst ? t.ansi1 : t.accent).bg(t.background)
        .child(h_flex().gap(10).items_center().justify_between()
          .child(div().flex_1().min_w(0).font_semibold().child(gitFirst ? "Install Git first" : "Before you launch"))
          .child(h_flex().id("setup-all").h(26).px(10).gap(5).flex_none().items_center().rounded(6)
            .bg(t.solid).border_1().border_color(t.solid).text_size(s.small).font_semibold().text_color(t.solid_foreground)
            .cursor_pointer().hover((st) => st.opacity(0.88)).active((st) => st.opacity(0.72))
            .on_mouse_down("left", stop).on_click(() => this.runSetup(items, "workflow-setup"))
            .child(button)))
        .child(div().text_size(s.small).child(what))
        .child(div().text_size(s.small).text_color(t.muted).child(detail)));
    }

    if (missingAgentsNoInstaller.length) {
      rows.push(div().text_size(s.small).text_color(t.muted).child(
        `${missingAgentsNoInstaller.map(label).join(", ")}: install it yourself, then click Re-check in Gate Toolchain.`));
    }

    if (stale.length) {
      const btnLabel = this.coreRestart.state === "running" ? "Refreshing…" : "Refresh Herdr's PATH →";
      rows.push(v_flex().gap(5).p(10).rounded(7).border_1().border_color(t.blocked).bg(t.background)
        .child(h_flex().gap(10).items_center().justify_between()
          .child(div().flex_1().min_w(0).font_semibold().child("Herdr's terminals can't see new installs yet"))
          .child(secondaryBtn("restart-core", btnLabel, t, (_e, cx) => this.restartCore(cx), true)))
        .child(div().text_size(s.small).text_color(t.muted).child(
          `${stale.join(", ")} ${stale.length === 1 ? "is" : "are"} installed, but herdr-core kept the PATH it had when it started, `
          + "so the lead and workers wouldn't find them. Refreshing updates herdr-core for new terminals; running terminals stay alive.")));
    }

    return rows.length ? v_flex().gap(8).children(rows) : null;
  }

  cycleTierAgent(tierKey, cx) {
    const src = this.selectableAgents.length > 0 ? this.selectableAgents : FALLBACK_AGENTS;
    const keys = src.map((a) => a.key);
    const cur = this.tierAgents[tierKey] || keys[0];
    const idx = keys.indexOf(cur);
    this.pickedAgents = true;
    this.tierAgents[tierKey] = keys[(idx + 1) % keys.length];
    cx.notify();
  }

  render(cx) {
    if (this.role === "toggle") return this.renderToggle();

    const t = theme();
    const s = S();
    const roles = this.activeRoles();
    const uniqueAgents = [...new Set([roles.lead, roles.t1, roles.t2, roles.t3])];
    const activeSp = spaces().find((sp) => sp.active && !sp.machine);
    const section = (label) => div().text_size(s.section).font_semibold().text_color(t.muted).child(label);

    return v_flex().id("workflow-studio-root").track_focus(this.handle).size_full().min_h(0).bg(t.popover).text_color(t.foreground).text_size(s.body)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { this.close(); cx.stop_propagation(); }
      })
      // Header
      .child(h_flex().h(52).px(18).gap(10).flex_none().items_center().border_b(1).border_color(t.border)
        .child(image("mods/workflow-studio/logo.svg").w(28).h(28).flex_none())
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(h_flex().gap(6).items_baseline()
            .child(div().text_size(s.title).font_semibold().child("Workflow Studio"))
            .child(div().text_size(s.small).text_color(t.muted).child(`v${MOD_VERSION}`)))
          .child(div().text_size(s.small).text_color(t.muted).child(
            `Choose your Orchestrator & Workers from ${this.installedAgents.length || "installed"} detected agent CLI(s)`
          )))
        .child(this.renderUpdateControl(t))
        .child(h_flex().h(20).px(6).items_center().rounded(4).border_1().border_color(t.border).text_size(s.small - 1).text_color(t.muted).child("Esc"))
        .child(secondaryBtn("close-top", "Close", t, () => this.close(), true)))

      // Body
      .child(div().id("wf-body").flex_1().min_h(0).overflow_y_scrollbar()
        .child(v_flex().p(18).gap(15)
          .children([this.renderSetupBanner(t)].filter(Boolean))
          // 1. Project Folder
          .child(v_flex().gap(6)
            .child(h_flex().justify_between().items_center()
              .child(section("1 · PROJECT DIRECTORY"))
              .children([activeSp && activeSp.folder ? secondaryBtn("use-active", `Use current space (${activeSp.name})`, t, (_e, cx) => {
                this.folder = activeSp.folder;
                this.folderInput.set_value(activeSp.folder);
                this.detectStack(cx);
                cx.notify();
              }, true) : null].filter(Boolean)))
            .child(h_flex().gap(8).items_center()
              .child(h_flex().flex_1().min_w(0).h(32).px(10).items_center().rounded(6).border_1().border_color(t.input).bg(t.background)
                .child(Input.new(this.folderInput).flex_1().min_w(0).h_full().text_size(s.body).text_color(t.foreground)))
              .child(secondaryBtn("browse-folder", "Browse…", t, (_e, cx) => this.browseFolder(cx)))))

          // 2. Who Orchestrates (Lead)?
          .child(v_flex().gap(6)
            .child(h_flex().justify_between().items_center()
              .child(section("2 · ORCHESTRATOR AGENT (LEAD — PLANS, CONTRACTS & REVIEW)"))
              .child(div().text_size(s.small).text_color(t.muted).child(`Command: ${commandForAgent(roles.lead, "lead", this.programMap[roles.lead]?.run)}`)))
            .child(this.renderAgentPicker(t, "pick-lead", this.leadAgent, (key, cx) => {
              this.pickedAgents = true;
              this.leadAgent = key;
              cx.notify();
            })))

          // 3. Who Implements (Workers)?
          .child(v_flex().gap(6)
            .child(h_flex().justify_between().items_center()
              .child(section("3 · IMPLEMENTER WORKERS (ISOLATED GIT WORKTREES)"))
              .child(secondaryBtn("split-tiers", this.splitTiers ? "Use single worker agent" : "Customize per tier…", t, (_e, cx) => {
                this.pickedAgents = true;
                this.splitTiers = !this.splitTiers;
                if (!this.splitTiers) {
                  this.tierAgents = { t1: this.workerAgent, t2: this.workerAgent, t3: this.workerAgent };
                }
                cx.notify();
              }, true)))
            .when(!this.splitTiers, (el) => el
              .child(this.renderAgentPicker(t, "pick-worker", this.workerAgent, (key, cx) => {
                this.pickedAgents = true;
                this.workerAgent = key;
                this.tierAgents = { t1: key, t2: key, t3: key };
                cx.notify();
              }))
              .child(div().text_size(s.small).text_color(t.muted).child(workerTierHint(this.workerAgent))))
            .when(this.splitTiers, (el) => el
              .child(h_flex().p(10).gap(8).flex_wrap().items_center().rounded(7).border_1().border_color(t.border).bg(t.background)
                .children([
                  ["t1", "Tier 1 · Low (Mechanical)"],
                  ["t2", "Tier 2 · Med (Standard)"],
                  ["t3", "Tier 3 · High (Escalation)"],
                ].map(([tk, label]) => {
                  const k = this.tierAgents[tk];
                  const prog = this.programMap[k] || FALLBACK_AGENTS.find((a) => a.key === k);
                  return h_flex().id(`tier-${tk}`).h(30).px(10).gap(6).items_center().rounded(6).cursor_pointer()
                    .border_1().border_color(t.accent).bg(t.chrome).hover((st) => st.bg(t.hover))
                    .on_mouse_down("left", stop).on_click((_e, cx) => this.cycleTierAgent(tk, cx))
                    .child(div().text_size(s.small).text_color(t.muted).child(`${label}:`))
                    .child(this.renderAgentIcon(t, prog, 13))
                    .child(div().font_semibold().text_size(s.small).child(displayNameForAgent(k, this.programMap)));
                })))))

          // 4. Stack & Rigor
          .child(h_flex().gap(14).items_start()
            .child(v_flex().flex_1().gap(6)
              .child(section("4 · TECH STACK"))
              .child(h_flex().gap(5).flex_wrap().children(STACKS.map(([k, label]) => {
                const on = this.stack === k;
                return h_flex().id(`stack-${k}`).h(28).px(10).items_center().rounded(6).cursor_pointer()
                  .border_1().border_color(on ? t.accent : t.border).bg(on ? t.selected : t.chrome)
                  .text_size(s.small).when(on, (el) => el.font_semibold())
                  .hover((st) => st.bg(on ? t.selected : t.hover)).on_mouse_down("left", stop)
                  .on_click((_e, cx) => this.pickStack(k, cx)).child(label);
              })))
              .child(div().text_size(s.small).text_color(t.muted).child(this.stackNote())))
            .child(v_flex().flex_1().gap(6)
              .child(section("5 · RIGOR PROFILE"))
              .child(h_flex().gap(5).flex_wrap().children(RIGORS.map(([k, label]) => {
                const on = this.rigor === k;
                return h_flex().id(`rigor-${k}`).h(28).px(10).items_center().rounded(6).cursor_pointer()
                  .border_1().border_color(on ? t.accent : t.border).bg(on ? t.selected : t.chrome)
                  .text_size(s.small).when(on, (el) => el.font_semibold())
                  .hover((st) => st.bg(on ? t.selected : t.hover)).on_mouse_down("left", stop)
                  .on_click((_e, cx) => { this.rigor = k; this.checkTools(cx); }).child(label);
              })))
              .child(div().text_size(s.small).text_color(t.muted).child(this.rigorNote()))))

          // 5. Account Verification
          .child(v_flex().gap(6)
            .child(h_flex().justify_between().items_center()
              .child(section("6 · SELECTED ACCOUNTS"))
              .child(secondaryBtn("verify-btn", "Verify Sign-In", t, (_e, cx) => this.verifyAccounts(cx), true)))
            .child(h_flex().gap(8).flex_wrap().children(uniqueAgents.map((k) => this.agentStatusChip(t, k)))))

          // 7. Gate toolchain
          .child(this.renderToolchain(t, section))

          // Overwrite checkbox
          .child(h_flex().id("overwrite-row").gap(8).items_center().cursor_pointer()
            .on_mouse_down("left", stop).on_click((_e, cx) => { this.overwrite = !this.overwrite; cx.notify(); })
            .child(div().size(16).flex_none().rounded(4).border_1().border_color(this.overwrite ? t.solid : t.input).bg(this.overwrite ? t.solid : t.background)
              .flex().items_center().justify_center().text_size(11).text_color(t.solid_foreground).child(this.overwrite ? "✓" : ""))
            .child(div().text_size(s.small).text_color(t.muted).child("Overwrite existing workflow files if target folder already has them")))

          .children([this.error ? div().p(10).rounded(6).border_1().border_color(t.ansi1).bg(t.background).text_size(s.small).text_color(t.ansi1).child(this.error) : null].filter(Boolean))))

      // Footer
      .child(h_flex().h(52).px(18).gap(10).flex_none().items_center().border_t(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().text_size(s.small).text_color(this.busy ? t.working : t.muted)
          .child(this.busy ? this.busyText : `Open anytime via top-bar 'workflow' button or ${this.windowPlatform() === "macos" ? "Cmd" : "Ctrl"}+Shift+P → Workflow Studio`))
        .child(secondaryBtn("cancel-btn", "Cancel", t, () => this.close()))
        .child(primaryBtn("create-btn", this.busy ? "Launching…" : "Launch Project in Herdr", t, !this.busy, (_e, cx) => this.bootstrapProject(cx))));
  }
}
