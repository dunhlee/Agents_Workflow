#!/usr/bin/env node
// Cross-platform zero-dependency npx installer for Herdr Workflow Studio.
// Usage: npx herdr-workflow-studio   (or: npx github:<owner>/<repo>)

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

// On Windows, ensure Git for Windows' bin/sh.exe is on User PATH for Herdr templates
if (process.platform === "win32" && !which("sh")) {
  const gitBinPath = which("git");
  if (gitBinPath) {
    const gitBinDir = path.join(path.dirname(path.dirname(gitBinPath)), "bin");
    if (fs.existsSync(path.join(gitBinDir, "sh.exe"))) {
      try {
        execFileSync("powershell.exe", [
          "-NoProfile", "-Command",
          `$u = [Environment]::GetEnvironmentVariable('Path','User'); if ($u -notlike '*${gitBinDir}*') { [Environment]::SetEnvironmentVariable('Path', "$u;${gitBinDir}", 'User') }`,
        ], { stdio: "ignore" });
      } catch {
        // Non-fatal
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

function isHerdrReady() {
  try {
    const out = execFileSync(herdrBin, ["status"], { stdio: ["ignore", "pipe", "ignore"], encoding: "utf8" });
    return /"layout"\s*:/.test(out);
  } catch {
    return false;
  }
}

if (!isHerdrReady()) {
  console.log("Starting Herdr…");
  const child = spawn(herdrBin, [], { detached: true, stdio: "ignore" });
  child.unref();
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (isHerdrReady()) break;
  }
}

if (isHerdrReady()) {
  try {
    execFileSync(herdrBin, ["do", "mod.open", JSON.stringify({ name: "workflow-studio" })], { stdio: "ignore" });
    console.log("[OK] Opened Workflow Studio inside Herdr!");
  } catch {
    console.log("[!] Press Ctrl+Shift+P (Cmd+Shift+P on macOS) in Herdr -> 'Workflow Studio: New / Setup Project…'");
  }
} else {
  console.log("[!] Herdr is still starting — press Ctrl+Shift+P (Cmd+Shift+P on macOS) -> 'Workflow Studio: New / Setup Project…'");
}
