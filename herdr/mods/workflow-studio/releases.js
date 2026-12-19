// Updates. Releases are this repo's vX.Y.Z tags; MOD_VERSION must equal package.json's "version"
// and the tag it ships in. Nothing reaches the network until the person clicks "Check for updates".
export const MOD_VERSION = "0.1.13";
export const UPDATE_REPO = "dunhlee/Agents_Workflow";
const RELEASE_TAG_RE = /^v(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;

export function versionParts(v) {
  const m = RELEASE_TAG_RE.exec(v.startsWith("v") ? v : "v" + v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

// The newest vX.Y.Z tag in `git ls-remote --tags --refs` output, or null.
export function latestReleaseTag(lsRemote) {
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
export function psEncodedCommand(script) {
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
export function updateArgv(tag, isWin) {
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
