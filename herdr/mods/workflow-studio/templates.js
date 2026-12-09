// Pure template & file generators for Workflow Studio.
// Dynamically tailors every generated .md file to the exact Orchestrator and Worker agents chosen.

import { buildOrchestratorMd, buildImplementerMd } from "./protocols.js";

export const STACKS = [
  ["rust", "Rust"],
  ["typescript", "TypeScript"],
  ["python", "Python"],
  ["go", "Go"],
  ["general", "General"],
];

export const RIGORS = [
  ["Strict", "Strict", "Contracts + 100% diff cov + strict gate"],
  ["Standard", "Standard", "Lint + tests + 90% diff coverage"],
  ["Rapid", "Rapid", "Fast prototype, minimal gates"],
];

export function workerTierHint(agentKey) {
  const k = String(agentKey || "").toLowerCase();
  if (k === "claude") return "Auto-tiers: Haiku (Low) · Sonnet (Med) · Opus (High)";
  if (k === "antigravity" || k === "agy") return "Auto-tiers: agy --effort low · medium · high";
  if (k === "codex") return "Auto-tiers: codex --no-daemon (reasoning effort: low · medium · high)";
  return "Runs " + (k || "agent") + " across Tier 1 / 2 / 3";
}

export function displayNameForAgent(agentKey, programMap = {}) {
  const k = String(agentKey || "").toLowerCase();
  if (programMap[k] && programMap[k].name) return programMap[k].name;
  if (k === "claude") return "Claude Code";
  if (k === "antigravity" || k === "agy") return "Antigravity (Gemini)";
  if (k === "gemini") return "Gemini CLI";
  if (k === "codex") return "Codex";
  if (k === "opencode") return "OpenCode";
  if (k === "copilot") return "GitHub Copilot";
  if (k === "pi") return "Pi";
  return agentKey || "Agent";
}

export function commandForAgent(agentKey, role, runArgv) {
  const k = String(agentKey || "claude").toLowerCase();
  if (k === "claude") {
    if (role === "lead") return "claude --model opus --effort high";
    if (role === "t1") return "claude --model haiku --effort low --disallowedTools Agent";
    if (role === "t2") return "claude --model sonnet --effort medium --disallowedTools Agent";
    return "claude --model opus --effort high --disallowedTools Agent";
  }
  if (k === "antigravity" || k === "agy") {
    if (role === "lead") return "agy --effort high";
    if (role === "t1") return "agy --effort low";
    if (role === "t2") return "agy --effort medium";
    return "agy --effort high";
  }
  if (k === "codex") {
    if (role === "t1") return 'codex --no-daemon -c model_reasoning_effort="low"';
    if (role === "t2") return 'codex --no-daemon -c model_reasoning_effort="medium"';
    return 'codex --no-daemon -c model_reasoning_effort="high"';
  }
  if (Array.isArray(runArgv) && runArgv.length > 0) {
    return runArgv.join(" ");
  }
  return k;
}

export function leadArgvForAgent(agentKey, runArgv) {
  const k = String(agentKey || "claude").toLowerCase();
  if (k === "claude") return ["claude", "--model", "opus", "--effort", "high"];
  if (k === "antigravity" || k === "agy") return ["agy", "--effort", "high"];
  if (k === "codex") return ["codex", "--no-daemon", "-c", 'model_reasoning_effort="high"'];
  if (Array.isArray(runArgv) && runArgv.length > 0) return [...runArgv];
  return [k];
}

function makeTpl(desc, cmd, body) {
  return ["---", "description: " + desc, "command: " + cmd, "---", "", body, ""].join("\n");
}

// Herdr templates live in one folder shared by every project (hc has no per-project templates), so
// each project's get names of their own: "<folder>-<hash>-impl-t2". The hash is of the project's
// absolute path, so two projects in folders of the same name don't collide, and relaunching the same
// folder rewrites the same templates. `caseInsensitive`: Windows and macOS paths.
export function templatePrefix(projectPath, caseInsensitive) {
  let p = String(projectPath).replace(/\\/g, "/").replace(/\/+$/, "");
  if (caseInsensitive) p = p.toLowerCase();
  let h = 0x811c9dc5; // FNV-1a, 32-bit
  for (let i = 0; i < p.length; i++) {
    h ^= p.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const hash = (h % 1679616).toString(36).padStart(4, "0"); // 36^4: four base-36 characters
  const leaf = (p.split("/").filter(Boolean).pop() || "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 16).replace(/-+$/, "");
  return (leaf || "project") + "-" + hash;
}

// The hc template name for each role, e.g. { lead: "myapp-k3f9-lead", t2: "myapp-k3f9-impl-t2" }.
export function templateNames(prefix) {
  return { lead: prefix + "-lead", t1: prefix + "-impl-t1", t2: prefix + "-impl-t2", t3: prefix + "-impl-t3" };
}

// The pre-0.1.7 names, shared by every project. Projects generated before then still dispatch to these.
export const LEGACY_TEMPLATE_NAMES = { lead: "lead", t1: "impl-t1", t2: "impl-t2", t3: "impl-t3" };

export function buildHerdrTemplates(roles, programMap = {}, names = LEGACY_TEMPLATE_NAMES, projectLabel = "") {
  const argvOf = (k) => (programMap[k] && programMap[k].run) ? programMap[k].run : null;
  const leadCmd = commandForAgent(roles.lead, "lead", argvOf(roles.lead));
  const t1Cmd = commandForAgent(roles.t1, "t1", argvOf(roles.t1));
  const t2Cmd = commandForAgent(roles.t2, "t2", argvOf(roles.t2));
  const t3Cmd = commandForAgent(roles.t3, "t3", argvOf(roles.t3));

  const implBody = "Your role is **Implementer**. Follow `IMPLEMENTER.md` and `PROJECT.md` strictly. Do not spawn subagents, amend commits, or run `just verify-strict`. Complete only the scoped task below, run the Done Gate, commit (`impl: <task-id>`), and report back via `hc send` as instructed.";

  const forProject = projectLabel ? " for " + projectLabel : "";
  return {
    [names.lead + ".md"]: makeTpl(
      "Orchestrator (lead)" + forProject + " - coordinates specs, worktrees, Herdr workers, and strict gates",
      leadCmd,
      "Your role is **Orchestrator**. Read `ORCHESTRATOR.md`, `PROJECT.md`, and `MODELS.md` first, and run `hc --skill` once so you know how to dispatch and wait on `" + names.t1 + "`, `" + names.t2 + "`, and `" + names.t3 + "` workers via `hc`. Do not write production implementation code unless asked by the Architect."
    ),
    [names.t1 + ".md"]: makeTpl("Tier 1 Implementer" + forProject + " (Low effort) - mechanical lint fixes and boilerplate", t1Cmd, implBody),
    [names.t2 + ".md"]: makeTpl("Tier 2 Implementer" + forProject + " (Medium effort, default) - scoped feature work", t2Cmd, implBody),
    [names.t3 + ".md"]: makeTpl("Tier 3 Implementer" + forProject + " (High effort, escalation) - complex logic and recovery", t3Cmd, implBody),
  };
}

// Command-line tools the generated justfile calls, so the wizard can check them before launch.
// `win` (PowerShell) / `unix` (sh) install commands run in a new Herdr tab only when the person
// clicks Install; null means there is no safe one-line install, and `hint` says what to do instead.
export const JUST_MIN_VERSION = [1, 44, 0];

const pipxUnix = (pkg) => "if command -v pipx >/dev/null 2>&1; then pipx install " + pkg + "; "
  + "elif command -v brew >/dev/null 2>&1; then brew install pipx && pipx ensurepath && pipx install " + pkg + "; "
  + "else python3 -m pip install --user pipx && python3 -m pipx ensurepath && python3 -m pipx install " + pkg + "; fi";
const pipxWin = (pkg) => "if (Get-Command pipx -ErrorAction SilentlyContinue) { pipx install " + pkg + " } else { "
  + "$py = if (Get-Command py -ErrorAction SilentlyContinue) { 'py' } else { 'python' }; "
  + "& $py -m pip install --user pipx; & $py -m pipx ensurepath; & $py -m pipx install " + pkg + " }";
const cargoInstall = (crate) => "cargo install --locked " + crate;

export const GATE_TOOLS = {
  git: {
    bin: "git", label: "git", hint: "install Git from https://git-scm.com/downloads",
    // Git for Windows also brings the sh.exe the wizard and the generated justfile run under.
    win: "if (Get-Command winget -ErrorAction SilentlyContinue) { winget install --id Git.Git -e --source winget } "
      + "else { Write-Host 'winget is not available: install Git from https://git-scm.com/downloads' -ForegroundColor Yellow }",
    unix: "if command -v brew >/dev/null 2>&1; then brew install git; "
      + "elif [ \"$(uname)\" = Darwin ]; then xcode-select --install; "
      + "elif command -v apt-get >/dev/null 2>&1; then sudo apt-get install -y git; "
      + "elif command -v dnf >/dev/null 2>&1; then sudo dnf install -y git; "
      + "elif command -v pacman >/dev/null 2>&1; then sudo pacman -S --needed --noconfirm git; "
      + "else echo 'Install Git from https://git-scm.com/downloads'; fi",
  },
  just: {
    bin: "just", label: "just >= 1.44", hint: "see https://just.systems/man/en/packages.html",
    win: "if (Get-Command winget -ErrorAction SilentlyContinue) { winget install --id Casey.Just -e } else { cargo install --locked just }",
    unix: "if command -v brew >/dev/null 2>&1; then brew install just; else cargo install --locked just; fi",
  },
  hc: { bin: "hc", label: "hc (herdr-core)", hint: "ships with Herdr: reinstall Herdr, then restart it", win: null, unix: null },
  cargo: { bin: "cargo", label: "cargo", hint: "install Rust from https://rustup.rs", win: null, unix: null },
  "cargo-nextest": { bin: "cargo-nextest", label: "cargo-nextest", win: cargoInstall("cargo-nextest"), unix: cargoInstall("cargo-nextest") },
  "cargo-llvm-cov": {
    bin: "cargo-llvm-cov", label: "cargo-llvm-cov",
    win: "rustup component add llvm-tools-preview; " + cargoInstall("cargo-llvm-cov"),
    unix: "rustup component add llvm-tools-preview && " + cargoInstall("cargo-llvm-cov"),
  },
  "cargo-mutants": { bin: "cargo-mutants", label: "cargo-mutants", win: cargoInstall("cargo-mutants"), unix: cargoInstall("cargo-mutants") },
  "diff-cover": { bin: "diff-cover", label: "diff-cover", win: pipxWin("diff-cover"), unix: pipxUnix("diff-cover") },
  pnpm: {
    bin: "pnpm", label: "pnpm", hint: "see https://pnpm.io/installation",
    win: "try { & { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor 3072; "
      + "([string](irm https://get.pnpm.io/install.ps1)).TrimStart([char]0xFEFF) | iex } } catch { "
      + "if (Get-Command npm -ErrorAction SilentlyContinue) { npm install -g pnpm } "
      + "elseif (Get-Command winget -ErrorAction SilentlyContinue) { winget install --id pnpm.pnpm -e --source winget } "
      + "else { Write-Host \"Install failed: $_\" -ForegroundColor Red } }",
    unix: "if command -v curl >/dev/null 2>&1; then curl -fsSL https://get.pnpm.io/install.sh | sh -; "
      + "elif command -v wget >/dev/null 2>&1; then wget -qO- https://get.pnpm.io/install.sh | sh -; "
      + "elif command -v brew >/dev/null 2>&1; then brew install pnpm; "
      + "elif command -v npm >/dev/null 2>&1; then npm install -g pnpm; "
      + "else echo 'Install pnpm from https://pnpm.io/installation'; fi",
  },
  node: {
    bin: "node", label: "node", hint: "install Node.js from https://nodejs.org",
    win: "if (Get-Command pnpm -ErrorAction SilentlyContinue) { "
      + "$pmaj = ((& pnpm --version 2>$null) -split '\\.')[0] -as [int]; "
      + "if ($pmaj -ge 11) { pnpm runtime set node lts -g } else { pnpm env use --global lts } } "
      + "elseif (Get-Command winget -ErrorAction SilentlyContinue) { winget install --id OpenJS.NodeJS.LTS -e --source winget } "
      + "else { Write-Host 'Install Node.js from https://nodejs.org' -ForegroundColor Yellow }",
    unix: "if command -v pnpm >/dev/null 2>&1; then "
      + "pmaj=$(pnpm --version 2>/dev/null | cut -d. -f1); "
      + "if [ \"${pmaj:-0}\" -ge 11 ] 2>/dev/null; then pnpm runtime set node lts -g; else pnpm env use --global lts; fi; "
      + "elif command -v brew >/dev/null 2>&1; then brew install node; "
      + "elif command -v apt-get >/dev/null 2>&1; then sudo apt-get install -y nodejs; "
      + "elif command -v dnf >/dev/null 2>&1; then sudo dnf install -y nodejs; "
      + "elif command -v pacman >/dev/null 2>&1; then sudo pacman -S --needed --noconfirm nodejs; "
      + "else echo 'Install Node.js from https://nodejs.org'; fi",
  },
  ruff: { bin: "ruff", label: "ruff", win: pipxWin("ruff"), unix: pipxUnix("ruff") },
  pytest: {
    bin: "pytest", label: "pytest",
    hint: "add pytest and pytest-cov to the project's dev dependencies and activate its environment before running just",
    win: null, unix: null,
  },
  go: { bin: "go", label: "go", hint: "install Go from https://go.dev/dl", win: null, unix: null },
};

// The GATE_TOOLS keys the justfile for this stack and rigor needs, in install order.
export function gateTools(stack, rigor) {
  const cov = rigor !== "Rapid";
  const strict = rigor === "Strict";
  const keys = ["git", "just", "hc"];
  if (stack === "rust") {
    keys.push("cargo", "cargo-nextest");
    if (cov) keys.push("cargo-llvm-cov", "diff-cover");
    if (strict) keys.push("cargo-mutants");
  } else if (stack === "typescript") {
    keys.push("pnpm", "node");
    if (cov) keys.push("diff-cover");
  } else if (stack === "python") {
    keys.push("ruff", "pytest");
    if (cov) keys.push("diff-cover");
  } else if (stack === "go") {
    keys.push("go");
  }
  return keys;
}

// Windows: put Git for Windows' bin/ (sh.exe, needed by the wizard and the generated justfile) on the
// *User* PATH. Reads the raw registry value so %VAR% entries and the REG_EXPAND_SZ type survive (the
// [Environment] Get/Set pair would expand them and rewrite the value as REG_SZ), then nudges running
// apps to reload the environment. Does nothing when Git isn't installed or the entry is already there.
export const ADD_GIT_SH_TO_USER_PATH_PS = [
  "$git = (Get-Command git -ErrorAction SilentlyContinue).Source; if (-not $git) { return }",
  "$bin = Join-Path (Split-Path (Split-Path $git -Parent) -Parent) 'bin'",
  "if (-not (Test-Path -LiteralPath (Join-Path $bin 'sh.exe'))) { return }",
  "$k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')",
  "$added = $false",
  "try {",
  "  $raw = [string]$k.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)",
  "  $parts = @($raw -split ';' | Where-Object { $_ })",
  "  if (-not ($parts | Where-Object { [Environment]::ExpandEnvironmentVariables($_).TrimEnd('\\') -ieq $bin.TrimEnd('\\') })) {",
  "    $k.SetValue('Path', (($parts + $bin) -join ';'), [Microsoft.Win32.RegistryValueKind]::ExpandString); $added = $true",
  "  }",
  "} finally { $k.Close() }",
  "if ($added) { [Environment]::SetEnvironmentVariable('HERDR_WF_PATH_REFRESH', '1', 'User'); [Environment]::SetEnvironmentVariable('HERDR_WF_PATH_REFRESH', $null, 'User') }",
].join("\n");

// Agent CLIs the wizard can install, each with its vendor's own standalone installer (none needs
// Node.js), then the CLI's sign-in. Each installer puts its binary in a per-user folder.
// `interactive`: the sign-in starts the agent itself, which the person quits to carry on.
export const AGENT_INSTALLERS = {
  claude: {
    label: "Claude Code", bin: "claude", login: "claude auth login",
    win: "https://claude.ai/install.ps1", unix: "curl -fsSL https://claude.ai/install.sh | bash",
  },
  antigravity: {
    label: "Antigravity", bin: "agy", login: "agy", interactive: true,
    win: "https://antigravity.google/cli/install.ps1", unix: "curl -fsSL https://antigravity.google/cli/install.sh | bash",
  },
  codex: {
    label: "Codex", bin: "codex", login: "codex login",
    win: "https://chatgpt.com/codex/install.ps1", unix: "curl -fsSL https://chatgpt.com/codex/install.sh | sh",
  },
};
AGENT_INSTALLERS.agy = AGENT_INSTALLERS.antigravity;

// Per-user folders the installers above (and pnpm, cargo, Homebrew) put programs in. A tab started
// before an install doesn't have them yet, so the setup script adds them itself.
export const UNIX_EXTRA_PATH = [
  "$HOME/.local/bin",
  "$HOME/.local/share/pnpm/bin",
  "$HOME/.local/share/pnpm",
  "$HOME/Library/pnpm/bin",
  "$HOME/Library/pnpm",
  "$HOME/.cargo/bin",
  "/opt/homebrew/bin",
  "/usr/local/bin",
];

const psQuote = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const shQuote = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

function loginSpecForAgent(key, programMap, isWindows) {
  if (AGENT_INSTALLERS[key]) return AGENT_INSTALLERS[key];
  const prog = programMap && programMap[key];
  const run = (prog && Array.isArray(prog.run) && prog.run.length) ? prog.run : [key];
  const bin = String(run[0] || "").trim();
  // A name or a full path (programs.json may give either); never a control character.
  if (!bin || /[\u0000-\u001f\u007f]/.test(bin)) return null;
  const quote = isWindows ? psQuote : shQuote;
  const words = run.map((a, i) => {
    const s = i === 0 ? bin : String(a);
    return /^[A-Za-z0-9._/:=-]+$/.test(s) ? s : quote(s);
  }).join(" ");
  // PowerShell runs a quoted path only through the call operator.
  const login = isWindows ? "& " + words : words;
  return { label: displayNameForAgent(key, programMap), bin, login, interactive: true };
}

// One script for a setup tab: installs the given gate tools (Git first), then the given agent CLIs,
// then signs in to the given agents (one that starts itself to sign in goes last), and finally
// reopens Workflow Studio, which reads the new PATH on its own: no Herdr restart.
// Each step runs even if an earlier one failed, so one bad install doesn't block the rest.
// Returns "" when there is nothing to do.
export function setupScript({ tools = [], install = [], signIn = [] }, isWindows, programMap = {}) {
  const toolSteps = tools.map((k) => GATE_TOOLS[k]).filter((tl) => tl && (isWindows ? tl.win : tl.unix));
  const uniq = (keys, mapFn) => {
    const seen = new Set();
    const out = [];
    for (const k of keys) {
      const item = mapFn(k);
      if (item && !seen.has(item.bin)) { seen.add(item.bin); out.push(item); }
    }
    return out;
  };
  const installs = uniq(install, (k) => AGENT_INSTALLERS[k]).filter((a) => (isWindows ? a.win : a.unix));
  const installBins = new Set(installs.map((a) => a.bin));
  const logins = uniq(signIn, (k) => loginSpecForAgent(k, programMap, isWindows))
    .sort((a, b) => Number(!!a.interactive) - Number(!!b.interactive));
  if (toolSteps.length + installs.length + logins.length === 0) return "";

  if (isWindows) {
    const lines = [
      "$ErrorActionPreference = 'Continue'",
      "$script:wfPathChanged = $false",
      // Persist new per-user install folders (e.g. ~/.local/bin from Claude Code) to HKCU\Environment\Path
      // while keeping REG_EXPAND_SZ and %VAR% entries intact, so herdr-core and new tabs find them at once.
      "function Add-WfUserPath([string]$Dir) {",
      "  if (-not $Dir -or -not (Test-Path -LiteralPath $Dir)) { return }",
      "  $sys = @(([Environment]::GetEnvironmentVariable('Path', 'Machine') -split ';') | Where-Object { $_ })",
      "  if ($sys | Where-Object { $_.TrimEnd('\\') -ieq $Dir.TrimEnd('\\') }) { return }",
      "  $k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')",
      "  try {",
      "    $raw = [string]$k.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)",
      "    $parts = @($raw -split ';' | Where-Object { $_ })",
      "    if (-not ($parts | Where-Object { [Environment]::ExpandEnvironmentVariables($_).TrimEnd('\\') -ieq $Dir.TrimEnd('\\') })) {",
      "      $k.SetValue('Path', (($parts + $Dir) -join ';'), [Microsoft.Win32.RegistryValueKind]::ExpandString)",
      "      $script:wfPathChanged = $true",
      "    }",
      "  } finally { $k.Close() }",
      "}",
      // Herdr gives new tabs the current user and system PATH; this re-reads it after each install.
      // Syncs PNPM_HOME first so a fresh `%PNPM_HOME%\bin` entry in User Path expands in this session.
      "function Update-WfPath {",
      "  $pn = [Environment]::GetEnvironmentVariable('PNPM_HOME', 'User')",
      "  if (-not $pn -and $env:LOCALAPPDATA -and (Test-Path -LiteralPath (Join-Path $env:LOCALAPPDATA 'pnpm'))) { $pn = Join-Path $env:LOCALAPPDATA 'pnpm' }",
      "  if ($pn) { $env:PNPM_HOME = $pn }",
      "  $env:Path = (@([Environment]::GetEnvironmentVariable('Path', 'Machine'), "
        + "[Environment]::GetEnvironmentVariable('Path', 'User'), (Join-Path $HOME '.local\\bin'), "
        + "(Join-Path $HOME '.cargo\\bin'), (Join-Path $env:LOCALAPPDATA 'agy\\bin'), "
        + "$(if ($env:PNPM_HOME) { Join-Path $env:PNPM_HOME 'bin' }), $env:PNPM_HOME, "
        + "(Join-Path $env:LOCALAPPDATA 'pnpm\\bin'), (Join-Path $env:LOCALAPPDATA 'pnpm'), "
        + "(Join-Path $env:ProgramFiles 'nodejs'), (Join-Path $env:APPDATA 'npm'), "
        + "(Join-Path $env:LOCALAPPDATA 'Microsoft\\WinGet\\Links')) | Where-Object { $_ }) -join ';'",
      "}",
      "Update-WfPath",
    ];
    for (const tl of toolSteps) {
      lines.push(
        "Write-Host " + psQuote("==> Installing " + tl.label) + " -ForegroundColor Cyan",
        tl.win,
        "Update-WfPath",
        "$wfCmd = Get-Command " + psQuote(tl.bin) + " -ErrorAction SilentlyContinue; if ($wfCmd -and $wfCmd.Source) { Add-WfUserPath (Split-Path $wfCmd.Source -Parent) }",
      );
      if (tl === GATE_TOOLS.git) lines.push("& { " + ADD_GIT_SH_TO_USER_PATH_PS + " }", "Update-WfPath");
    }
    for (const a of installs) {
      lines.push(
        "Write-Host " + psQuote("==> Installing " + a.label) + " -ForegroundColor Cyan",
        // A child scope keeps the installer's StrictMode and $ErrorActionPreference out of this script.
        "try { & { irm " + a.win + " | iex } } catch { Write-Host \"Install failed: $_\" -ForegroundColor Red }",
        "Update-WfPath",
        "$wfCmd = Get-Command " + psQuote(a.bin) + " -ErrorAction SilentlyContinue; if ($wfCmd -and $wfCmd.Source) { Add-WfUserPath (Split-Path $wfCmd.Source -Parent) }",
      );
    }
    if (toolSteps.length + installs.length > 0) {
      // Broadcast WM_SETTINGCHANGE even when an installer (pnpm setup, winget, pipx) edited HKCU\Environment itself.
      lines.push("[Environment]::SetEnvironmentVariable('HERDR_WF_PATH_REFRESH', '1', 'User'); [Environment]::SetEnvironmentVariable('HERDR_WF_PATH_REFRESH', $null, 'User'); Update-WfPath");
    } else {
      lines.push("if ($script:wfPathChanged) { [Environment]::SetEnvironmentVariable('HERDR_WF_PATH_REFRESH', '1', 'User'); [Environment]::SetEnvironmentVariable('HERDR_WF_PATH_REFRESH', $null, 'User'); Update-WfPath }");
    }
    for (const a of logins) {
      const missingMsg = installBins.has(a.bin)
        ? `${a.bin} was not found: its install above did not finish.`
        : `${a.bin} was not found on PATH.`;
      lines.push(
        "if (Get-Command " + psQuote(a.bin) + " -ErrorAction SilentlyContinue) { Write-Host " + psQuote("==> Signing in to " + a.label) + " -ForegroundColor Cyan; "
          + (a.interactive ? "Write-Host " + psQuote("Sign in, then quit " + a.label + " to carry on.") + " -ForegroundColor Yellow; " : "")
          + a.login + " } else { Write-Host " + psQuote(missingMsg) + " -ForegroundColor Yellow }",
      );
    }
    lines.push(
      "Write-Host ''",
      "Write-Host 'Done. Press Enter to go back to Workflow Studio.' -ForegroundColor Green",
      "[void][Console]::ReadLine()",
      // mod.open toggles, so open the wizard only if it isn't showing already.
      "$open = $false; try { $open = ((herdr-app status | Out-String | ConvertFrom-Json).overlays | ConvertTo-Json -Depth 8 -Compress) -match 'workflow-studio' } catch { }",
      // powershell.exe is Windows PowerShell 5.1, which passes a native argument's quotes unescaped.
      "if (-not $open) { herdr-app do mod.open '{\\\"name\\\":\\\"workflow-studio\\\"}' | Out-Null; "
        + "if ($LASTEXITCODE -ne 0) { Write-Host 'Press Ctrl+Shift+P -> Workflow Studio to reopen it.' -ForegroundColor Yellow; [void][Console]::ReadLine() } }",
      "",
    );
    return lines.join("\n");
  }

  const lines = [
    "wf_path() { "
      + "if [ -z \"${PNPM_HOME:-}\" ]; then "
      + "if [ -d \"$HOME/Library/pnpm\" ]; then PNPM_HOME=\"$HOME/Library/pnpm\"; export PNPM_HOME; "
      + "elif [ -d \"${XDG_DATA_HOME:-$HOME/.local/share}/pnpm\" ]; then PNPM_HOME=\"${XDG_DATA_HOME:-$HOME/.local/share}/pnpm\"; export PNPM_HOME; fi; fi; "
      + "PATH=\"${PNPM_HOME:+$PNPM_HOME/bin:$PNPM_HOME:}" + UNIX_EXTRA_PATH.join(":") + ":$PATH\"; export PATH; hash -r 2>/dev/null; }",
    "wf_path",
  ];
  for (const tl of toolSteps) lines.push("echo " + shQuote("==> Installing " + tl.label), tl.unix, "wf_path");
  for (const a of installs) lines.push("echo " + shQuote("==> Installing " + a.label), a.unix, "wf_path");
  for (const a of logins) {
    const missingMsg = installBins.has(a.bin)
      ? `${a.bin} was not found: its install above did not finish.`
      : `${a.bin} was not found on PATH.`;
    lines.push(
      "if command -v " + shQuote(a.bin) + " >/dev/null 2>&1; then echo " + shQuote("==> Signing in to " + a.label) + "; "
        + (a.interactive ? "echo " + shQuote("Sign in, then quit " + a.label + " to carry on.") + "; " : "")
        + a.login + "; else echo " + shQuote(missingMsg) + "; fi",
    );
  }
  lines.push(
    "echo",
    "printf 'Done. Press Enter to go back to Workflow Studio. '; read -r _ || true",
    // mod.open toggles, so open the wizard only if it isn't showing already.
    "if herdr-app status 2>/dev/null | tr -d '\\n' | grep -q '\"overlays\": *\\[[^]]*workflow-studio'; then :; "
      + "elif ! herdr-app do mod.open '{\"name\":\"workflow-studio\"}' >/dev/null 2>&1; then "
      + "printf 'Press Cmd/Ctrl+Shift+P -> Workflow Studio to reopen it. '; read -r _ || true; fi",
    "",
  );
  return lines.join("\n");
}

// Marker written into generated text files. Overwrite mode only deletes obsolete files that carry
// it, and backs up any differing file that does not, so hand-written files are never lost.
export const GENERATED_MARKER = "Generated by Workflow Studio";

// Every task id becomes a branch (`feat/<id>`) and a folder (`../wt-<id>`): keep it to a safe charset.
export const TASK_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

const COMMON_IGNORES = ["/.tasks/STATUS.md", "/.tasks/*.log"];

// Per-stack gate configuration.
// - testPaths / srcScan: git pathspecs (shell words) for test files and for non-test source.
// - escapeRegex / skipRegex: POSIX ERE matched against *added* lines only (diff-scoped), so
//   brownfield code is never blamed for lines the task did not write. Empty disables the scan.
// - Regexes must not contain a single quote: they are interpolated into '...' in the justfile.
function stackDetails(stack) {
  if (stack === "typescript") {
    return {
      label: "TypeScript",
      escapes: "`any`, `as unknown as`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `eslint-disable`",
      wiring: "`package.json`, `pnpm-lock.yaml` / `package-lock.json`, `src/index.ts`",
      gitignore: ["node_modules/", "dist/", "coverage/"],
      testPaths: "':(glob)**/tests/**' ':(glob)**/__tests__/**' ':(glob)**/*.test.*' ':(glob)**/*.spec.*'",
      srcScan: "':(glob)**/*.ts' ':(glob)**/*.tsx' ':(glob)**/*.mts' ':(glob)**/*.cts' ':(exclude,glob)**/tests/**' ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/*.test.*' ':(exclude,glob)**/*.spec.*' ':(exclude,glob)**/*.d.ts'",
      escapeRegex: "(:|<|[[:space:]]as)[[:space:]]*any([^A-Za-z0-9_]|$)|as unknown as|@ts-ignore|@ts-expect-error|@ts-nocheck|eslint-disable",
      skipRegex: "\\.(skip|only|todo)\\(|(^|[^A-Za-z0-9_.])x(it|describe|test)\\(",
      justCheck: "    pnpm run lint\n    pnpm exec tsc --noEmit\n    pnpm test -- --run",
      justCov: "    pnpm test -- --run --coverage --coverage.reporter=lcov\n    diff-cover coverage/lcov.info --compare-branch={{base}} --fail-under={{cov_threshold}}",
      justStrict: null,
    };
  }
  if (stack === "python") {
    return {
      label: "Python",
      escapes: "`# type: ignore`, `# noqa`, `# pragma: no cover`, bare `except:`, `eval(`",
      wiring: "`pyproject.toml`, `uv.lock` / `requirements.txt`, `src/__init__.py`",
      gitignore: ["__pycache__/", ".venv/", ".pytest_cache/", ".coverage", "coverage.xml"],
      testPaths: "':(glob)**/tests/**' ':(glob)**/test_*.py' ':(glob)**/*_test.py' ':(glob)**/conftest.py'",
      srcScan: "':(glob)**/*.py' ':(exclude,glob)**/tests/**' ':(exclude,glob)**/test_*.py' ':(exclude,glob)**/*_test.py' ':(exclude,glob)**/conftest.py'",
      escapeRegex: "#[[:space:]]*type:[[:space:]]*ignore|#[[:space:]]*noqa|#[[:space:]]*pragma:[[:space:]]*no cover|except[[:space:]]*:|(^|[^A-Za-z0-9_.])eval\\(",
      skipRegex: "pytest\\.mark\\.(skip|skipif|xfail)|unittest\\.skip|pytest\\.skip\\(",
      justCheck: "    ruff format --check .\n    ruff check .\n    pytest -q",
      justCov: "    pytest --cov --cov-report=xml -q\n    diff-cover coverage.xml --compare-branch={{base}} --fail-under={{cov_threshold}}",
      justStrict: null,
    };
  }
  if (stack === "go") {
    return {
      label: "Go",
      escapes: "`//nolint`, `panic(`, `unsafe.Pointer`",
      wiring: "`go.mod`, `go.sum`, `main.go`",
      gitignore: ["bin/", "coverage.out"],
      testPaths: "':(glob)**/*_test.go' ':(glob)**/testdata/**'",
      srcScan: "':(glob)**/*.go' ':(exclude,glob)**/*_test.go'",
      escapeRegex: "//[[:space:]]*nolint|(^|[^A-Za-z0-9_.])panic\\(|unsafe\\.Pointer",
      skipRegex: "t\\.Skip(f|Now)?\\(",
      justCheck: "    go vet ./...\n    go test ./...",
      // Diff coverage for Go needs a converter (e.g. gocover-cobertura) before diff-cover; the
      // Orchestrator wires it up when tailoring this file. -race needs cgo (a C compiler on Windows).
      justCov: "    go test -race -coverprofile=coverage.out ./...",
      justStrict: null,
    };
  }
  if (stack === "general") {
    return {
      label: "General / Polyglot",
      escapes: "stack-specific lint/type suppressions without Architect approval",
      wiring: "top-level dependency manifests and shared entrypoint barrels",
      gitignore: [],
      testPaths: "tests/",
      srcScan: ".",
      escapeRegex: "",
      skipRegex: "",
      justCheck: '    @echo "Configure project lint + test commands in the justfile check recipe" >&2; exit 1',
      justCov: '    @echo "Configure a coverage command in the justfile cov recipe"',
      justStrict: null,
    };
  }
  return {
    label: "Rust",
    escapes: "`#[allow(...)]` / `#[expect(...)]`, `unsafe`, `#[mutants::skip]` (regex on added lines); `.unwrap()`, `.expect(...)`, `panic!`, `todo!`, `unimplemented!`, `dbg!` (Clippy on non-test code, added lines only)",
    wiring: "`Cargo.toml`, `Cargo.lock`, `src/lib.rs`, `src/main.rs`",
    gitignore: ["/target/", "/mutants.out*/", "*.lcov", "*.profraw"],
    testPaths: "':(glob)**/tests/**'",
    srcScan: "':(glob)**/*.rs' ':(exclude,glob)**/tests/**' ':(exclude,glob)**/benches/**' ':(exclude,glob)**/examples/**' ':(exclude,glob)**/build.rs'",
    escapeRegex: "unsafe([^A-Za-z0-9_]|$)|#!?\\[(allow|expect)\\(|mutants::skip",
    skipRegex: "#\\[ignore",
    // Clippy's default targets (lib + bins) leave out #[cfg(test)] code, so tests may still unwrap.
    // Its findings are intersected with the diff's added lines so pre-existing code never fails the gate.
    rustLints: "-D clippy::unwrap_used -D clippy::expect_used -D clippy::panic -D clippy::todo -D clippy::unimplemented -D clippy::dbg_macro",
    justCheck: "    cargo fmt --all -- --check\n    cargo clippy --all-targets --all-features --locked --quiet --message-format=short -- -D warnings\n    cargo nextest run --locked --status-level fail --final-status-level fail",
    justCov: "    cargo llvm-cov nextest --locked --lcov --output-path target/lcov.info --quiet\n    diff-cover target/lcov.info --compare-branch={{base}} --fail-under={{cov_threshold}}",
    justStrict: "    mkdir -p target\n    git diff --no-ext-diff \"$(git merge-base {{base}} HEAD)\" --output=target/branch.diff\n    cargo mutants --in-diff target/branch.diff --test-tool nextest --output target/mutants",
  };
}

// Generated POSIX-sh audit recipe (runs under Git for Windows' sh.exe too). See stackDetails().
function auditRecipe(s) {
  const lines = [
    "# 2. Zero-token guardrail audit: contract-test integrity, no deleted/skipped tests, no escape hatches.",
    "#    Scans the diff against the merge-base (committed + uncommitted changes to tracked files).",
    '[script("sh")]',
    "audit:",
    "    set -u",
    "    mb=$(git merge-base {{base}} HEAD) || exit 1",
    "    added() { git diff --no-color --no-ext-diff --src-prefix=a/ --dst-prefix=b/ -U0 \"$mb\" -- \"$@\"; }",
    "    plus() { grep -E '^\\+' | grep -vE '^\\+\\+\\+ ' || true; }",
    "    fail=0",
    "    # A. Contract tests are immutable. Reference: tag contract/<id> (pinned by the Orchestrator),",
    "    #    else the FIRST `contract:` commit on this branch (a later one cannot re-baseline them).",
    "    br=$(git symbolic-ref -q --short HEAD || true)",
    "    csha=$(git rev-parse -q --verify \"refs/tags/contract/${br#feat/}^{commit}\" 2>/dev/null || true)",
    "    [ -n \"$csha\" ] || csha=$(git log --reverse --format=%H --grep='^contract:' \"$mb..HEAD\" | head -n 1)",
    "    if [ -n \"$csha\" ]; then",
    "        files=$(git diff-tree --no-commit-id --name-only -r \"$csha\" -- {{test_paths}})",
    "        if [ -n \"$files\" ]; then",
    "            nl=$(printf '\\n_'); oifs=$IFS; IFS=${nl%_}; set -f",
    "            git diff --quiet --no-ext-diff \"$csha\" -- $files",
    "            rc=$?; set +f; IFS=$oifs",
    "            if [ \"$rc\" -ne 0 ]; then",
    "                echo \"audit: contract tests changed since $csha (they are immutable; add new tests in new files):\" >&2",
    "                oifs=$IFS; IFS=${nl%_}; set -f",
    "                git diff --stat --no-ext-diff \"$csha\" -- $files >&2",
    "                set +f; IFS=$oifs",
    "                fail=1",
    "            fi",
    "        fi",
    "    fi",
    "    # B. Tests are never deleted or skipped after the contract (or, without one, the merge-base).",
    "    #    After `just wt-sync` rebases the branch, the tag still names the pre-rebase commit, so compare",
    "    #    with the contract commit as it now sits on this branch; base-branch test changes then stay out.",
    "    ref=$mb",
    "    if [ -n \"$csha\" ]; then",
    "        if git merge-base --is-ancestor \"$csha\" HEAD; then ref=$csha",
    "        else onb=$(git log --reverse --format=%H --grep='^contract:' \"$mb..HEAD\" | head -n 1); ref=${onb:-$mb}; fi",
    "    fi",
    "    gone=$(git diff --name-only --no-ext-diff --diff-filter=D \"$ref\" -- {{test_paths}})",
    "    if [ -n \"$gone\" ]; then echo \"audit: tests deleted: $gone\" >&2; fail=1; fi",
    "    if [ -n '{{skip_regex}}' ]; then",
    "        hits=$(mb=$ref added {{test_paths}} | plus | grep -E '{{skip_regex}}' || true)",
    "        if [ -n \"$hits\" ]; then printf 'audit: tests skipped/ignored:\\n%s\\n' \"$hits\" >&2; fail=1; fi",
    "    fi",
    "    # C. No forbidden escape hatches on added non-test lines (Orchestrator-only override: allow_escapes=true).",
    "    if [ \"{{allow_escapes}}\" != \"true\" ]; then",
    "        if [ -n '{{escape_regex}}' ]; then",
    "            hits=$(added {{src_scan}} | plus | grep -E '{{escape_regex}}' || true)",
    "            if [ -n \"$hits\" ]; then printf 'audit: forbidden escape hatches in non-test code:\\n%s\\n' \"$hits\" >&2; fail=1; fi",
    "        fi",
  ];
  if (s.rustLints) {
    lines.push(
      "        mkdir -p target",
      "        added {{src_scan}} | awk '/^\\+\\+\\+ /{f=substr($0,5); sub(/^b\\//,\"\",f); next} /^@@/{split($3,a,\",\"); n=substr(a[1],2)+0; next} /^\\+/{print f \":\" n; n++}' > target/wf-added.txt",
      "        cargo clippy --locked --quiet --message-format=short -- {{escape_lints}} 2>&1 | tr '\\\\' '/' | grep -E '^[^ ]+:[0-9]+:[0-9]+: error: ' > target/wf-lints.txt || true",
      "        hits=$(awk -F: 'NR==FNR{a[$0]=1; next} (($1 \":\" $2) in a)' target/wf-added.txt target/wf-lints.txt)",
      "        if [ -n \"$hits\" ]; then printf 'audit: forbidden panics/unwraps in non-test code (Clippy):\\n%s\\n' \"$hits\" >&2; fail=1; fi",
    );
  }
  lines.push("    fi", "    exit $fail");
  return lines.join("\n");
}

function mdMarker(md) {
  return "<!-- " + GENERATED_MARKER + ". Edit freely: re-running the wizard with Overwrite backs up changed files to *.bak. -->\n" + md;
}

// Claude Code project permissions, shared by lead and workers (they read the same committed file).
// This is not a sandbox: an agent that can edit code and run its tests can run arbitrary code.
// The rules stop accidental or prompt-injected high-impact actions from running without a human:
// - no blanket `Bash(hc *)`: `hc exec` runs any command and `hc keys` can answer another agent's
//   permission prompt, so neither is auto-allowed and `hc keys` is denied outright;
// - amend, force-push and hard reset are denied (the gates rely on commit history).
export const CLAUDE_SETTINGS = {
  permissions: {
    allow: [
      "Read", "Edit", "Write", "Glob", "Grep",
      "Bash(just check*)", "Bash(just audit*)", "Bash(just cov*)", "Bash(just wt-*)",
      "Bash(git status*)", "Bash(git diff*)", "Bash(git log*)", "Bash(git show*)",
      "Bash(git add *)", "Bash(git commit -m *)",
      "Bash(hc run *)", "Bash(hc wait*)", "Bash(hc read *)", "Bash(hc send *)",
      "Bash(hc ls*)", "Bash(hc get *)", "Bash(hc templates*)", "Bash(hc --skill*)",
    ],
    deny: [
      "Bash(git reset --hard*)", "Bash(git commit --amend*)", "Bash(git commit * --amend*)",
      "Bash(git push --force*)", "Bash(git push -f*)", "Bash(hc keys *)",
    ],
  },
};

function gitignoreLines(s) {
  return [...s.gitignore, ...COMMON_IGNORES];
}

// Builds a vendor-specific entrypoint file (e.g., CLAUDE.md or GEMINI.md) tailored to the exact role(s)
// that vendor fills in this project!
function buildVendorEntrypointMd(fileName, vendorLabel, isLead, isWorker, base = "main") {
  if (isLead && !isWorker) {
    return [
      "# " + fileName + " — " + vendorLabel + " (Orchestrator)",
      "",
      "In this project, **" + vendorLabel + "** is configured exclusively as the **Orchestrator (`lead`)**.",
      "",
      "- Read and follow **`ORCHESTRATOR.md`**, **`PROJECT.md`**, and **`MODELS.md`**.",
      "- Dispatch scoped tasks to Implementer workers via Herdr (`hc`) rather than writing production code directly.",
      "",
    ].join("\n");
  }
  if (!isLead && isWorker) {
    return [
      "# " + fileName + " — " + vendorLabel + " (Implementer)",
      "",
      "In this project, **" + vendorLabel + "** is configured exclusively as an **Implementer (`impl-t1` / `impl-t2` / `impl-t3`)**.",
      "",
      "- Read and follow **`IMPLEMENTER.md`**, **`PROJECT.md`**, and your assigned **`.tasks/<task-id>.md`**.",
      "- Stay strictly within `Files in scope`, run `just check` and `just cov`, commit (`impl: <task-id>`), and never act as Orchestrator or spawn subagents.",
      "",
    ].join("\n");
  }
  // Dual-role (e.g., Claude-Only or Gemini-Only): this agent fills BOTH Orchestrator and Implementer!
  return [
    "# " + fileName + " — " + vendorLabel + " (Orchestrator & Implementer)",
    "",
    "In this project, **" + vendorLabel + "** runs **both** the Orchestrator (`lead`) and Implementer (`impl-t1..t3`) roles.",
    "",
    "Select your active protocol from your current workspace:",
    "1. **Task worktree (`wt-*` / branch `feat/*` / `.tasks/<task-id>.md` assigned):** You are an **Implementer** -> follow **`IMPLEMENTER.md`** and **`PROJECT.md`**.",
    "2. **Base branch (`" + base + "` / launched as `lead`):** You are the **Orchestrator** -> follow **`ORCHESTRATOR.md`**, **`PROJECT.md`**, and **`MODELS.md`**.",
    "",
  ].join("\n");
}

export function buildProjectFiles({ stack, rigor, roles, programMap = {}, isWindows, baseBranch = "main", templates = LEGACY_TEMPLATE_NAMES }) {
  const tn = templates;
  const s = stackDetails(stack);
  const base = /^[A-Za-z0-9._\/-]+$/.test(String(baseBranch)) ? String(baseBranch) : "main";
  const covTarget = rigor === "Strict" ? "100" : (rigor === "Standard" ? "90" : "0");
  const argvOf = (k) => (programMap[k] && programMap[k].run) ? programMap[k].run : null;

  const leadKey = String(roles.lead || "claude").toLowerCase();
  const workerKeys = [roles.t1, roles.t2, roles.t3].map((x) => String(x || "claude").toLowerCase());
  const uniqueWorkers = [...new Set(workerKeys)];

  const leadLabel = displayNameForAgent(leadKey, programMap);
  const workerLabels = uniqueWorkers.map((k) => displayNameForAgent(k, programMap));
  const workerSummary = workerLabels.join(", ");

  const leadCmd = commandForAgent(leadKey, "lead", argvOf(leadKey));
  const t1Cmd = commandForAgent(roles.t1, "t1", argvOf(roles.t1));
  const t2Cmd = commandForAgent(roles.t2, "t2", argvOf(roles.t2));
  const t3Cmd = commandForAgent(roles.t3, "t3", argvOf(roles.t3));

  const shellHeader = isWindows
    ? 'set shell := ["sh", "-cu"]\nset windows-shell := ["sh", "-cu"]'
    : 'set shell := ["sh", "-cu"]';

  // Task ids arrive as exported `$id` parameters (never interpolated into the script text), and are
  // validated before use so an id cannot inject shell or escape `../wt-<id>`.
  const idGuard = '    @case "$id" in ""|-*|.*|*[!A-Za-z0-9._-]*) echo "invalid task id: \'$id\' (use letters, digits, . _ -)" >&2; exit 1;; esac';
  const strictBody = rigor !== "Strict"
    ? '    @echo "' + rigor + ' profile: cov passed (no mutation gate)"'
    : (s.justStrict || '    @echo "No mutation-testing tool configured for ' + s.label + ': cov passed. Add one here when tailoring."');

  const justfile = [
    "# " + GENERATED_MARKER + ": multi-agent quality gates & worktree lifecycle (" + s.label + ", " + rigor + " profile).",
    "# Requires just >= 1.44 ([script] recipes) and a POSIX sh (Git for Windows' sh.exe on Windows).",
    shellHeader,
    "",
    'base := "' + base + '"',
    'cov_threshold := "' + covTarget + '"',
    'allow_escapes := "false"',
    'test_paths := "' + s.testPaths + '"',
    'src_scan := "' + s.srcScan + '"',
    "escape_regex := '" + s.escapeRegex + "'",
    "skip_regex := '" + s.skipRegex + "'",
    ...(s.rustLints ? ['escape_lints := "' + s.rustLints + '"'] : []),
    "",
    "# 1. Fast inner loop while implementing",
    "check:",
    s.justCheck,
    "",
    auditRecipe(s),
    "",
    "# 3. Worker done gate",
    "cov: check audit",
    rigor === "Rapid" ? '    @echo "Rapid profile: check + audit passed"' : s.justCov,
    "",
    "# 4. Strict orchestrator gate before Architect handoff",
    "verify-strict: cov",
    strictBody,
    "",
    "# Create an isolated worktree for a task (just wt-new auth-token)",
    "wt-new $id:",
    idGuard,
    '    git worktree add "../wt-$id" -b "feat/$id" {{base}}',
    '    mkdir -p "../wt-$id/.tasks"',
    "",
    "# Rebase a task worktree onto the latest base branch and run fast checks before merge",
    "wt-sync $id:",
    idGuard,
    '    cd "../wt-$id" && git rebase {{base}} && just check',
    "",
    "# Remove a merged task worktree, its local feature branch and its contract tag",
    "wt-clean $id:",
    idGuard,
    '    rm -rf "../wt-$id/target"',
    '    git worktree remove "../wt-$id"',
    '    git branch -d "feat/$id"',
    '    -git tag -d "contract/$id"',
    "",
  ].join("\n");

  const projectMd = [
    "# PROJECT.md — Project & Architect Configuration",
    "",
    "Single source of truth read by both the Orchestrator (`ORCHESTRATOR.md`) and Implementer (`IMPLEMENTER.md`).",
    "",
    "## Active Project Profile",
    "- **Orchestrator (`lead`):** `" + leadLabel + "` (`" + leadCmd + "`)",
    "- **Implementer Workers (`impl-t1..t3`):** `" + workerSummary + "`",
    "- **Stack / Languages:** `" + s.label + "`",
    "- **Rigor Profile:** `" + rigor + "` *(Strict | Standard | Rapid)*",
    "- **Base Branch:** `" + base + "`",
    "- **Task Size Target:** `50-200 LOC`",
    "- **Isolation Strategy:** `git worktree` per parallel task (`just wt-new <task-id>`)",
    "- **Dispatch Runner:** `Herdr` (`hc` templates for this project: `" + tn.lead + "`, `" + tn.t1 + "`, `" + tn.t2 + "`, `" + tn.t3 + "`; see `MODELS.md`)",
    "",
    "## Verification Gates (`justfile`)",
    "- **Fast Check (Implementer inner loop):** `just check`",
    "- **Guardrail Audit:** `just audit`",
    "- **Done Gate (Implementer before commit):** `just cov`",
    "- **Strict Gate (Orchestrator pre-handoff):** `just verify-strict`",
    "- **Pre-Merge Sync (Orchestrator before merge):** `just wt-sync <id>`",
    "",
    "## Stack Guardrails",
    "- **Forbidden Escape Hatches (non-test code):** " + s.escapes,
    "- **Shared Wiring Files (Orchestrator commits on `" + base + "` before parallel waves):** " + s.wiring,
    "- **Circuit Breaker Limits:** `3` consecutive stalls on the same error · `8` total gate runs per session",
    "",
    "## Architect Preferences",
    "- **Approval Checkpoints:** Pause for Architect sign-off before spawning workers when introducing new modules, public APIs/interfaces, external dependencies, or protocol edits.",
    "- **Gate Overrides:** Only the Orchestrator may run gates with `allow_escapes=true` or a lowered `cov_threshold`, and must record why in the handoff.",
    "- **Direct Orchestrator Edits:** Orchestrator may edit docs, `.tasks/*`, `justfile`, and shared wiring stubs directly, delegating feature implementation to Implementer workers.",
    "",
  ].join("\n");

  const modelsMd = [
    "# MODELS.md — Active Fleet Routing",
    "",
    "*Configured for Orchestrator: **" + leadLabel + "** · Workers: **" + workerSummary + "***",
    "",
    "| Role | Herdr Template (`hc run`) | Agent | Command | Responsibility |",
    "| :--- | :--- | :--- | :--- | :--- |",
    "| **Architect** | — | Human | — | Goals, invariants, module boundaries, merge approval |",
    "| **Orchestrator (`lead`)** | `" + tn.lead + "` | " + leadLabel + " | `" + leadCmd + "` | Wave/DAG specs, contract tests, `hc` dispatch, strict gate & review |",
    "| **Tier 1 (`impl-t1`)** | `" + tn.t1 + "` | " + displayNameForAgent(roles.t1, programMap) + " | `" + t1Cmd + "` | Mechanical lint/format fixes, boilerplate, simple coverage branches |",
    "| **Tier 2 (`impl-t2`)** | `" + tn.t2 + "` | " + displayNameForAgent(roles.t2, programMap) + " | `" + t2Cmd + "` | Default workhorse for scoped feature tasks against contract tests |",
    "| **Tier 3 (`impl-t3`)** | `" + tn.t3 + "` | " + displayNameForAgent(roles.t3, programMap) + " | `" + t3Cmd + "` | Circuit-breaker escalation, concurrency, complex logic |",
    "",
    "Herdr keeps templates in one folder shared by all projects, so this project's have names of their own. Workflow Studio rewrites them each time it launches this folder; to change an agent, relaunch with **Overwrite** on rather than editing only this table.",
    "",
  ].join("\n");

  const agentsMd = [
    "# AGENTS.md — Project Agent Role Router",
    "",
    "- **Orchestrator (`lead`):** " + leadLabel + " (`" + leadCmd + "`)",
    "- **Implementer Workers (`impl-t1..t3`):** " + workerSummary,
    "",
    "Select your active protocol:",
    "1. **Implementer (`impl-t1` / `impl-t2` / `impl-t3`):** If your prompt assigns `.tasks/<task-id>.md` OR your working directory is a `wt-*` worktree (`feat/*` branch), follow **`IMPLEMENTER.md`** and **`PROJECT.md`** strictly.",
    "2. **Orchestrator (`lead`):** If you are on `" + base + "` or launched as `lead` to coordinate with the Human Architect, follow **`ORCHESTRATOR.md`**, **`PROJECT.md`**, and **`MODELS.md`**.",
    "",
  ].join("\n");

  const files = {
    "ORCHESTRATOR.md": mdMarker(buildOrchestratorMd(leadLabel, workerSummary, base, tn)),
    "IMPLEMENTER.md": mdMarker(buildImplementerMd(leadLabel, workerSummary)),
    "PROJECT.md": mdMarker(projectMd),
    "MODELS.md": mdMarker(modelsMd),
    "AGENTS.md": mdMarker(agentsMd),
    "justfile": justfile,
  };

  // Generate vendor-specific entrypoint .md files ONLY for the agents actually selected,
  // with exact role binding (Orchestrator-only, Implementer-only, or Dual-role)!
  const isClaudeLead = leadKey === "claude";
  const isClaudeWorker = uniqueWorkers.includes("claude");
  if (isClaudeLead || isClaudeWorker) {
    files["CLAUDE.md"] = mdMarker(buildVendorEntrypointMd("CLAUDE.md", "Claude Code", isClaudeLead, isClaudeWorker, base));
    files[".claude/settings.json"] = JSON.stringify(CLAUDE_SETTINGS, null, 2) + "\n";
  }

  const isGemKey = (k) => k === "antigravity" || k === "agy" || k === "gemini";
  const isGemLead = isGemKey(leadKey);
  const isGemWorker = uniqueWorkers.some(isGemKey);
  if (isGemLead || isGemWorker) {
    const gemLabel = (leadKey === "gemini" || uniqueWorkers.includes("gemini")) ? "Gemini CLI" : "Antigravity (Gemini)";
    files["GEMINI.md"] = mdMarker(buildVendorEntrypointMd("GEMINI.md", gemLabel, isGemLead, isGemWorker, base));
  }

  const isCopilotLead = leadKey === "copilot";
  const isCopilotWorker = uniqueWorkers.includes("copilot");
  if (isCopilotLead || isCopilotWorker) {
    files[".github/copilot-instructions.md"] = mdMarker(buildVendorEntrypointMd("copilot-instructions.md", "GitHub Copilot", isCopilotLead, isCopilotWorker, base));
  }

  const isCodexLead = leadKey === "codex";
  const isCodexWorker = uniqueWorkers.includes("codex");
  if (isCodexLead || isCodexWorker) {
    files[".codex/config.toml"] = [
      "#:schema https://developers.openai.com/codex/config-schema.json",
      "# " + GENERATED_MARKER + ": scoped workspace-write sandbox for Herdr Git worktrees.",
      "# Codex reads a project config only in a trusted project. A worktree's commits write to the",
      "# main checkout's .git, which may need an approval under workspace-write.",
      'sandbox_mode = "workspace-write"',
      'approval_policy = "on-request"',
      "",
    ].join("\n");
  }

  // Track unused vendor files so Overwrite mode can clean them up when switching fleets (e.g. Hybrid -> Claude-Only)
  const obsoleteFiles = [];
  if (!isClaudeLead && !isClaudeWorker) obsoleteFiles.push("CLAUDE.md");
  if (!isGemLead && !isGemWorker) obsoleteFiles.push("GEMINI.md");
  if (!isCopilotLead && !isCopilotWorker) obsoleteFiles.push(".github/copilot-instructions.md");
  if (!isCodexLead && !isCodexWorker) obsoleteFiles.push(".codex/config.toml");

  return { files, obsoleteFiles, gitignore: gitignoreLines(s), baseBranch: base };
}
