import { exec, hc, home, settings } from "herdr";
import { UNIX_EXTRA_PATH } from "./templates.js";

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
export async function sysExec(bin, args = [], options = {}) {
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
export function isHostWindows() {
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
export function forgetFreshPath() {
  freshPathPromise = null;
  cachedSh = null;
}

// Runs a POSIX sh script with its arguments ("$1"...): native sh on macOS/Linux/WSL, Git for Windows'
// bin/sh.exe on Windows (found through git when sh itself isn't on PATH).
export async function runSh(script, args = [], options = undefined) {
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
