#!/usr/bin/env node
// Cross-platform zero-dependency npx installer for Herdr Workflow Studio.
// Usage: npx github:dunhlee/Agents_Workflow   (or `npx github:dunhlee/Agents_Workflow#v0.1.1` to pin a release)

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const modSrc = path.join(repoRoot, "herdr", "mods", "workflow-studio");

function which(bin) {
  try {
    const cmd = process.platform === "win32" ? "where.exe" : "which";
    const out = execFileSync(cmd, [bin], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return out.split(/\r?\n/).find(Boolean)?.trim() || null;
  } catch {
    return null;
  }
}

const herdrBin = which("herdr-app");
if (!herdrBin) {
  const hint = process.platform === "win32"
    ? "irm https://herdr.dev/install.ps1 | iex"
    : "curl -fsSL https://herdr.dev/install.sh | sh";
  console.error(`Error: 'herdr-app' not found on PATH.\nInstall Herdr first: ${hint}`);
  process.exit(1);
}

// On Windows, ensure Git for Windows' bin/ (sh.exe, used by the generated justfile) is on the User PATH.
// The directory is passed through an environment variable, never spliced into the script text, and the
// raw registry value is edited so %VAR% entries and the REG_EXPAND_SZ type survive.
const ADD_TO_USER_PATH_PS = [
  "$bin = $env:WF_GIT_BIN",
  "$k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')",
  "try {",
  "  $raw = [string]$k.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)",
  "  $parts = @($raw -split ';' | Where-Object { $_ })",
  "  if ($parts | Where-Object { [Environment]::ExpandEnvironmentVariables($_).TrimEnd('\\') -ieq $bin.TrimEnd('\\') }) { exit 0 }",
  "  $k.SetValue('Path', (($parts + $bin) -join ';'), [Microsoft.Win32.RegistryValueKind]::ExpandString)",
  "} finally { $k.Close() }",
  "[Environment]::SetEnvironmentVariable('HERDR_WF_PATH_REFRESH', '1', 'User'); [Environment]::SetEnvironmentVariable('HERDR_WF_PATH_REFRESH', $null, 'User')",
].join("\n");

if (process.platform === "win32" && !which("sh")) {
  const gitBinPath = which("git");
  if (gitBinPath) {
    const gitBinDir = path.join(path.dirname(path.dirname(gitBinPath)), "bin");
    if (fs.existsSync(path.join(gitBinDir, "sh.exe"))) {
      try {
        execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ADD_TO_USER_PATH_PS], {
          stdio: "ignore",
          env: { ...process.env, WF_GIT_BIN: gitBinDir },
        });
        console.log(`[OK] Added ${gitBinDir} (POSIX sh) to your User PATH`);
      } catch {
        console.warn(`[!] Could not add ${gitBinDir} to your User PATH; add it yourself so 'just' can find sh.exe`);
      }
    }
  }
}

const appHome = process.env.HERDR_APP_HOME || path.join(os.homedir(), ".config", "herdr-app");
const modDst = path.join(appHome, "mods", "workflow-studio");
fs.mkdirSync(modDst, { recursive: true });
fs.cpSync(modSrc, modDst, { recursive: true, force: true });

try {
  execFileSync(herdrBin, ["check", modDst], { stdio: "pipe", encoding: "utf8" });
} catch (err) {
  console.error("herdr-app check failed:\n" + (err.stderr || err.stdout || err.message));
  process.exit(1);
}
console.log(`[OK] Installed Workflow Studio GUI mod into ${modDst}`);

function herdrStatus() {
  try {
    const out = execFileSync(herdrBin, ["status"], { stdio: ["ignore", "pipe", "ignore"], encoding: "utf8" });
    // Ready means the status names a layout, whatever its shape (same test as install.sh/install.ps1).
    if (!/"layout"\s*:/.test(out)) return null;
    try {
      return JSON.parse(out);
    } catch {
      return {}; // ready, but no overlays to read: mod.open runs as before
    }
  } catch {
    return null;
  }
}

let status = herdrStatus();
if (!status) {
  console.log("Starting Herdr…");
  const child = spawn(herdrBin, [], { detached: true, stdio: "ignore" });
  child.unref();
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 500));
    status = herdrStatus();
    if (status) break;
  }
}

if (status) {
  try {
    // mod.open toggles, so leave an already-open overlay in place (Herdr hot-reloads the updated files).
    const alreadyOpen = Array.isArray(status.overlays) && JSON.stringify(status.overlays).includes("workflow-studio");
    if (!alreadyOpen) {
      execFileSync(herdrBin, ["do", "mod.open", JSON.stringify({ name: "workflow-studio" })], { stdio: "ignore" });
    }
    console.log("[OK] Opened Workflow Studio inside Herdr!");
  } catch {
    console.log("[!] Press Ctrl+Shift+P (Cmd+Shift+P on macOS) in Herdr -> 'Workflow Studio: New / Setup Project…'");
  }
} else {
  console.log("[!] Herdr is still starting — press Ctrl+Shift+P (Cmd+Shift+P on macOS) -> 'Workflow Studio: New / Setup Project…'");
}
