<#
.SYNOPSIS
    Bootstraps a project for the Multi-Agent Herdr Workflow (Option A):
    1. Ensures non-elevated Windows session (prevents Herdr named-pipe lockouts)
    2. Verifies Claude Code & Gemini (agy / gemini) accounts — launches interactive login if needed
    3. Installs Herdr templates (lead, impl-t1, impl-t2, impl-t3) & config into %APPDATA%\herdr-core
    4. Scaffolds workflow files & Git baseline into the target project folder
    5. Opens the project Space & 'lead' Orchestrator tab inside herdr-app

.EXAMPLE
    .\Setup-HerdrProject.ps1
    .\Setup-HerdrProject.ps1 -ProjectPath "$HOME\Desktop\MyNewApp" -SpaceName "my-new-app"
#>
[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [string]$ProjectPath = (Get-Location).Path,

    [Parameter()]
    [string]$SpaceName = "",

    [Parameter()]
    [ValidateSet("auto", "claude", "agy", "gemini", "codex", "opencode", "copilot", "pi")]
    [string]$OrchestratorCli = "auto",

    [Parameter()]
    [ValidateSet("auto", "claude", "agy", "gemini", "codex", "opencode", "copilot", "pi")]
    [string]$WorkerCli = "auto",

    [Parameter()]
    [switch]$SkipLivePing,

    [Parameter()]
    [switch]$OverwriteWorkflow,

    [Parameter()]
    [switch]$NoLaunchApp
)

$ErrorActionPreference = "Stop"
$TemplateRoot = $PSScriptRoot

function Write-Step([string]$Title) {
    Write-Host "`n==> $Title" -ForegroundColor Cyan
}

function Write-Ok([string]$Msg) {
    Write-Host "  [OK] $Msg" -ForegroundColor Green
}

function Write-Warn([string]$Msg) {
    Write-Host "  [!]  $Msg" -ForegroundColor Yellow
}

# Safely invoke native CLIs (including GUI-subsystem binaries like herdr-app.exe by piping through Out-String)
# without PowerShell 5.1 throwing NativeCommandError when stderr has warnings/progress.
function Invoke-Native {
    param(
        [Parameter(Mandatory)][scriptblock]$Command,
        [Parameter()][string]$WorkingDirectory = ""
    )
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    if ($WorkingDirectory) { Push-Location $WorkingDirectory }
    try {
        $global:LASTEXITCODE = 0
        $text = (& $Command 2>&1 | Out-String)
        $code = $LASTEXITCODE
        return @{
            ExitCode = $code
            Success  = ($code -eq 0)
            Output   = if ($null -ne $text) { $text.Trim() } else { "" }
        }
    } finally {
        if ($WorkingDirectory) { Pop-Location }
        $ErrorActionPreference = $prevEap
    }
}

# Windows PowerShell 5.1 (and pwsh with $PSNativeCommandArgumentPassing = 'Legacy') hands native programs an
# argument's quotes unescaped, and wraps it in quotes of its own depending on where its spaces fall, so JSON
# reaches them broken; PowerShell 7.3+ escapes arguments itself. For the legacy case, spaces (which compressed
# JSON only has inside strings) become \u0020 so PowerShell never adds quotes, and quotes are escaped by MSVC
# rules (backslashes before a quote are doubled, then \").
function ConvertTo-NativeJsonArg([string]$Json) {
    if ($PSVersionTable.PSVersion -ge [version]'7.3' -and $PSNativeCommandArgumentPassing -ne 'Legacy') { return $Json }
    return [regex]::Replace($Json.Replace(' ', ([string][char]92 + 'u0020')), '(\\*)"', { param($m) ($m.Groups[1].Value * 2) + '\"' })
}

# ---------------------------------------------------------------------------
# 1. Non-Elevated Windows Session Check & Binary Discovery
# ---------------------------------------------------------------------------
Write-Step "1/6 Checking Windows session & required binaries"

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Running as Administrator! Close this window and run Setup-HerdrProject.ps1 from a NORMAL (non-elevated) PowerShell terminal so Herdr's Windows named pipe stays accessible to desktop & SSH sessions."
}
Write-Ok "Running in a standard (non-Administrator) user session."

$HerdrBins = @{}
foreach ($bin in @("git", "just", "hc", "herdr-app")) {
    $res = Invoke-Native { cmd.exe /c "where $bin" }
    $found = ($res.Output -split "`r?`n" | Where-Object { $_ } | Select-Object -First 1)
    if (-not $res.Success -or -not $found) {
        throw "Required CLI '$bin' was not found on PATH. Please install it and retry."
    }
    $HerdrBins[$bin] = $found.Trim()
    Write-Ok "Found ${bin}: $($HerdrBins[$bin])"
}

# Herdr templates on Windows require POSIX 'sh' on User PATH (provided by Git for Windows' bin\sh.exe)
$shCheck = Invoke-Native { cmd.exe /c "where sh" }
if (-not $shCheck.Success -or -not $shCheck.Output) {
    $gitRoot = Split-Path (Split-Path $HerdrBins["git"] -Parent) -Parent
    $gitBinDir = Join-Path $gitRoot "bin"
    if (Test-Path -LiteralPath (Join-Path $gitBinDir "sh.exe")) {
        # Edit the raw registry value so %VAR% entries and the REG_EXPAND_SZ type survive
        # ([Environment]::Get/SetEnvironmentVariable would expand them and store REG_SZ).
        $envKey = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')
        try {
            $raw = [string]$envKey.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
            $parts = @($raw -split ';' | Where-Object { $_ })
            if (-not ($parts | Where-Object { [Environment]::ExpandEnvironmentVariables($_).TrimEnd('\') -ieq $gitBinDir.TrimEnd('\') })) {
                $envKey.SetValue('Path', (($parts + $gitBinDir) -join ';'), [Microsoft.Win32.RegistryValueKind]::ExpandString)
                [Environment]::SetEnvironmentVariable('HERDR_WF_PATH_REFRESH', '1', 'User')
                [Environment]::SetEnvironmentVariable('HERDR_WF_PATH_REFRESH', $null, 'User')
            }
        } finally { $envKey.Close() }
        $env:Path = "$env:Path;$gitBinDir"
        Write-Ok "Added '$gitBinDir' (POSIX sh.exe for Herdr templates) to User PATH."
    } else {
        throw "Herdr templates require 'sh.exe' on PATH (normally inside Git for Windows 'bin\sh.exe')."
    }
} else {
    Write-Ok "Found sh: $(($shCheck.Output -split "`r?`n" | Select-Object -First 1).Trim())"
}

function Find-AgentCli([string]$Preferred, [string[]]$Fallbacks) {
    $candidates = if ($Preferred -eq "auto") { $Fallbacks } else { @($Preferred) }
    foreach ($c in $candidates) {
        $r = Invoke-Native { cmd.exe /c "where $c" }
        $hit = ($r.Output -split "`r?`n" | Where-Object { $_ } | Select-Object -First 1)
        if ($r.Success -and $hit) { return $c }
    }
    return $null
}

$ResolvedOrch = Find-AgentCli -Preferred $OrchestratorCli -Fallbacks @("agy", "gemini", "claude", "codex", "opencode", "copilot", "pi")
if (-not $ResolvedOrch) {
    throw "No supported Orchestrator agent CLI found on PATH (checked: agy, gemini, claude, codex, opencode, copilot, pi)."
}
Write-Ok "Selected Orchestrator (lead): $ResolvedOrch"

$ResolvedWorker = Find-AgentCli -Preferred $WorkerCli -Fallbacks @("claude", "agy", "gemini", "codex", "opencode", "copilot", "pi")
if (-not $ResolvedWorker) {
    throw "No supported Worker agent CLI found on PATH."
}
Write-Ok "Selected Implementer Workers (impl-t1..t3): $ResolvedWorker"

$SelectedClis = @($ResolvedOrch, $ResolvedWorker) | Select-Object -Unique

# ---------------------------------------------------------------------------
# 2. Verify Selected Claude Account (only if Claude is used as Lead or Worker)
# ---------------------------------------------------------------------------
Write-Step "2/6 Verifying Claude account (if selected)"
if ($SelectedClis -contains "claude") {
    function Test-ClaudeAuth {
        $res = Invoke-Native -WorkingDirectory $env:TEMP { claude auth status --json }
        if (-not $res.Success -or -not $res.Output) { return $false }
        try {
            if ($res.Output -match '(?s)(\{.*\})') {
                $status = $Matches[1] | ConvertFrom-Json
                if ($null -ne $status.loggedIn) { return [bool]$status.loggedIn }
                if ($null -ne $status.authenticated) { return [bool]$status.authenticated }
            }
            return ($res.Output -notmatch '"loggedIn"\s*:\s*false')
        } catch {
            return $false
        }
    }

    if (-not (Test-ClaudeAuth)) {
        Write-Warn "Claude Code is not signed in. Launching 'claude auth login'..."
        claude auth login
        if (-not (Test-ClaudeAuth)) {
            throw "Claude authentication still appears unverified. Run 'claude auth login' manually and retry."
        }
    }
    Write-Ok "Claude auth token present."

    if (-not $SkipLivePing) {
        Write-Host "  ... Running 1-token Claude connectivity check (haiku)..." -ForegroundColor DarkGray
        $claudeProbe = Invoke-Native -WorkingDirectory $env:TEMP { claude -p --model haiku "Reply with the single word OK" }
        if (-not $claudeProbe.Success) {
            Write-Warn "Claude live probe failed; launching 'claude auth login'..."
            claude auth login
            $claudeProbe = Invoke-Native -WorkingDirectory $env:TEMP { claude -p --model haiku "Reply with the single word OK" }
            if (-not $claudeProbe.Success) {
                throw "Claude live API probe failed after login:`n$($claudeProbe.Output)"
            }
        }
        Write-Ok "Claude live model probe succeeded."
    }
} else {
    Write-Ok "Claude not selected in active fleet; skipping Claude check."
}

# ---------------------------------------------------------------------------
# 3. Verify Selected Gemini / Antigravity Account (only if agy/gemini selected)
# ---------------------------------------------------------------------------
Write-Step "3/6 Verifying Gemini / Antigravity account (if selected)"
$gemCli = $SelectedClis | Where-Object { $_ -in @("agy", "gemini") } | Select-Object -First 1
if ($gemCli) {
    function Test-GeminiAuth([string]$CliName) {
        return Invoke-Native -WorkingDirectory $env:TEMP { & $CliName -p "Reply with the single word OK" }
    }

    $gemCheck = Test-GeminiAuth -CliName $gemCli
    if (-not $gemCheck.Success) {
        Write-Warn "$gemCli is not authenticated yet (or cached token expired)."
        Write-Host "  1. '$gemCli' will open interactively now so you can sign in with Google." -ForegroundColor Yellow
        Write-Host "  2. Once signed in and at the prompt, type '/exit' (or press Ctrl+D twice) to continue setup." -ForegroundColor Yellow
        Read-Host "  Press Enter to launch $gemCli sign-in"
        & $gemCli
        $gemCheck = Test-GeminiAuth -CliName $gemCli
        if (-not $gemCheck.Success) {
            throw "$gemCli verification failed after interactive login:`n$($gemCheck.Output)"
        }
    }
    Write-Ok "Gemini ($gemCli) authentication & live model probe succeeded."
} else {
    Write-Ok "Gemini / Antigravity not selected in active fleet; skipping Gemini check."
}

# Verify Selected OpenAI Codex Account (only if codex selected)
if ($SelectedClis -contains "codex") {
    Write-Step "3b/6 Verifying OpenAI Codex account"
    $codexStatus = Invoke-Native -WorkingDirectory $env:TEMP { codex login status }
    if (-not $codexStatus.Success) {
        if ($env:OPENAI_API_KEY) {
            Write-Host "  ... Authenticating Codex via OPENAI_API_KEY..." -ForegroundColor DarkGray
            # Pipe the key on stdin (never on a command line). cmd's `echo %KEY% |` appended a trailing space.
            [void](Invoke-Native { $env:OPENAI_API_KEY | codex login --with-api-key })
        } else {
            Write-Warn "Codex is not signed in. Launching 'codex login' (sign in via your browser)..."
            codex login
        }
        $codexStatus = Invoke-Native -WorkingDirectory $env:TEMP { codex login status }
        if (-not $codexStatus.Success) {
            throw "Codex authentication still appears unverified. Run 'codex login' manually and retry."
        }
    }
    Write-Ok "Codex login verified."

    if (-not $SkipLivePing) {
        Write-Host "  ... Running 1-token Codex connectivity check..." -ForegroundColor DarkGray
        $codexProbe = Invoke-Native -WorkingDirectory $env:TEMP { codex exec --ephemeral "Reply with the single word OK" }
        if (-not $codexProbe.Success) {
            throw "Codex live probe failed:`n$($codexProbe.Output)"
        }
        Write-Ok "Codex live model probe succeeded."
    }
}

# ---------------------------------------------------------------------------
# 4. Install Herdr Config & Templates + Verify herdr-core
# ---------------------------------------------------------------------------
Write-Step "4/6 Configuring Herdr Core & worker templates"

$herdrCfgDir = Join-Path $env:APPDATA "herdr-core"
$herdrTplDir = Join-Path $herdrCfgDir "templates"
New-Item -ItemType Directory -Force -Path $herdrTplDir | Out-Null

Copy-Item (Join-Path $TemplateRoot "herdr\templates\*.md") $herdrTplDir -Force

function Get-RoleCommand([string]$Cli, [string]$Role) {
    switch ($Cli) {
        "claude" {
            if ($Role -eq "lead") { return "claude --model opus --effort high" }
            if ($Role -eq "t1")   { return "claude --model haiku --effort low --disallowedTools Agent" }
            if ($Role -eq "t2")   { return "claude --model sonnet --effort medium --disallowedTools Agent" }
            return "claude --model opus --effort high --disallowedTools Agent"
        }
        "agy" {
            if ($Role -eq "t1") { return "agy --effort low" }
            if ($Role -eq "t2") { return "agy --effort medium" }
            return "agy --effort high"
        }
        "codex" {
            if ($Role -eq "t1") { return 'codex --no-daemon -c model_reasoning_effort="low"' }
            if ($Role -eq "t2") { return 'codex --no-daemon -c model_reasoning_effort="medium"' }
            return 'codex --no-daemon -c model_reasoning_effort="high"'
        }
        default { return $Cli }
    }
}

$utf8NoBom = [System.Text.UTF8Encoding]::new($false)
$tplMapping = @{
    "lead.md"    = (Get-RoleCommand -Cli $ResolvedOrch -Role "lead")
    "impl-t1.md" = (Get-RoleCommand -Cli $ResolvedWorker -Role "t1")
    "impl-t2.md" = (Get-RoleCommand -Cli $ResolvedWorker -Role "t2")
    "impl-t3.md" = (Get-RoleCommand -Cli $ResolvedWorker -Role "t3")
}
foreach ($kv in $tplMapping.GetEnumerator()) {
    $p = Join-Path $herdrTplDir $kv.Key
    if (Test-Path $p) {
        # Read as UTF-8 explicitly: Windows PowerShell 5.1's Get-Content reads BOM-less files as ANSI,
        # which turned the em dash in the templates into mojibake ("\u00E2\u20AC\u201D") on every run.
        $c = [System.IO.File]::ReadAllText($p, [System.Text.Encoding]::UTF8) -replace '^\uFEFF', ''
        $c = $c -replace '(?m)^command:\s*\S+.*$', "command: $($kv.Value)"
        [System.IO.File]::WriteAllText($p, $c, $utf8NoBom)
    }
}

$cfgDest = Join-Path $herdrCfgDir "config.toml"
if (-not (Test-Path $cfgDest)) {
    Copy-Item (Join-Path $TemplateRoot "herdr\config.toml") $cfgDest
    Write-Ok "Installed default config to $cfgDest"
} else {
    Write-Ok "Kept existing $cfgDest"
}

$tplOut = Invoke-Native { hc templates }
if (-not $tplOut.Success) {
    Write-Host "  ... Starting herdr-core daemon..." -ForegroundColor DarkGray
    [void](Invoke-Native { hc server start })
    $tplOut = Invoke-Native { hc templates }
    if (-not $tplOut.Success) {
        throw "Could not connect to herdr-core:`n$($tplOut.Output)"
    }
}
Write-Ok "Herdr Core active. Installed templates in ${herdrTplDir}: lead, impl-t1, impl-t2, impl-t3."

# ---------------------------------------------------------------------------
# 5. Initialize Target Project Directory & Git Baseline
# ---------------------------------------------------------------------------
Write-Step "5/6 Preparing project workspace"

if (-not (Test-Path $ProjectPath)) {
    New-Item -ItemType Directory -Force -Path $ProjectPath | Out-Null
    Write-Ok "Created project directory: $ProjectPath"
}
$ResolvedProject = (Resolve-Path $ProjectPath).Path
$NormalizedTemplateRoot = (Resolve-Path $TemplateRoot).Path

# Same guards as the Workflow Studio mod: never the home folder or a drive root, and never a folder
# nested inside another Git repository (`../wt-<id>` worktrees would land inside that repository).
$trimmedProject = $ResolvedProject.TrimEnd('\')
if ($trimmedProject -ieq $HOME.TrimEnd('\') -or $trimmedProject -match '^[A-Za-z]:$') {
    throw "Pick a project folder, not your home folder or a drive root ($ResolvedProject)."
}
$topRes = Invoke-Native -WorkingDirectory $ResolvedProject { git rev-parse --show-toplevel }
if ($topRes.Success -and $topRes.Output) {
    $top = (Resolve-Path -LiteralPath ($topRes.Output -split "`r?`n")[0].Trim()).Path.TrimEnd('\')
    if ($top -ine $trimmedProject) {
        throw "This folder is inside the Git repository at $top. Choose that repository's root, or a folder outside any repository."
    }
}

if ($ResolvedProject -ne $NormalizedTemplateRoot) {
    $baseFiles = @("ORCHESTRATOR.md", "IMPLEMENTER.md", "PROJECT.md", "justfile", ".gitignore")
    foreach ($f in $baseFiles) {
        $src = Join-Path $NormalizedTemplateRoot $f
        $dst = Join-Path $ResolvedProject $f
        if ($OverwriteWorkflow -or -not (Test-Path $dst)) {
            if ($f -eq "justfile") {
                # The recipes after the marker (herdr-setup, project-init, gui) run this repo's own scripts,
                # which a project does not have.
                $jf = [System.IO.File]::ReadAllText($src, [System.Text.Encoding]::UTF8)
                $cut = $jf.IndexOf("# ---- Workflow Studio repo only")
                if ($cut -ge 0) { $jf = $jf.Substring(0, $cut).TrimEnd() + "`n" }
                [System.IO.File]::WriteAllText($dst, $jf, $utf8NoBom)
            } else {
                Copy-Item $src $dst -Force
            }
            Write-Ok "Copied $f -> $ResolvedProject"
        } else {
            Write-Host "  [-] Kept existing $f" -ForegroundColor DarkGray
        }
    }

    # Dynamically write MODELS.md, AGENTS.md, and vendor-specific entrypoints (CLAUDE.md / GEMINI.md)
    # tailored specifically to $ResolvedOrch and $ResolvedWorker!
    $leadCmdStr = Get-RoleCommand -Cli $ResolvedOrch -Role "lead"
    $t1CmdStr   = Get-RoleCommand -Cli $ResolvedWorker -Role "t1"
    $t2CmdStr   = Get-RoleCommand -Cli $ResolvedWorker -Role "t2"
    $t3CmdStr   = Get-RoleCommand -Cli $ResolvedWorker -Role "t3"

    $modelsDst = Join-Path $ResolvedProject "MODELS.md"
    if ($OverwriteWorkflow -or -not (Test-Path $modelsDst)) {
        $modelsContent = @(
            "# MODELS.md — Active Fleet Routing",
            "",
            "*Configured for Orchestrator: **$ResolvedOrch** · Workers: **$ResolvedWorker***",
            "",
            "| Role / Herdr Template | Agent | Command | Responsibility |",
            "| :--- | :--- | :--- | :--- |",
            "| **Architect** | Human | — | Goals, invariants, module boundaries, merge approval |",
            "| **Orchestrator (``lead``)** | $ResolvedOrch | ``$leadCmdStr`` | Wave/DAG specs, contract tests, ``hc`` dispatch, strict gate & review |",
            "| **Tier 1 (``impl-t1``)** | $ResolvedWorker | ``$t1CmdStr`` | Mechanical lint/format fixes, boilerplate, simple coverage branches |",
            "| **Tier 2 (``impl-t2``)** | $ResolvedWorker | ``$t2CmdStr`` | Default workhorse for scoped feature tasks against contract tests |",
            "| **Tier 3 (``impl-t3``)** | $ResolvedWorker | ``$t3CmdStr`` | Circuit-breaker escalation, concurrency, complex logic |"
        ) -join "`n"
        [System.IO.File]::WriteAllText($modelsDst, $modelsContent + "`n", $utf8NoBom)
        Write-Ok "Generated tailored MODELS.md ($ResolvedOrch -> $ResolvedWorker)"
    }

    $agentsDst = Join-Path $ResolvedProject "AGENTS.md"
    if ($OverwriteWorkflow -or -not (Test-Path $agentsDst)) {
        $agentsContent = @(
            "# AGENTS.md — Project Agent Role Router",
            "",
            "- **Orchestrator (``lead``):** ``$ResolvedOrch`` (``$leadCmdStr``)",
            "- **Implementer Workers (``impl-t1..t3``):** ``$ResolvedWorker``",
            "",
            "Select your active protocol:",
            "1. **Implementer (``impl-t1`` / ``impl-t2`` / ``impl-t3``):** If your prompt assigns ``.tasks/<task-id>.md`` OR your working directory is a ``wt-*`` worktree (``feat/*`` branch), follow **``IMPLEMENTER.md``** and **``PROJECT.md``** strictly.",
            "2. **Orchestrator (``lead``):** If you are on ``main`` or launched as ``lead``, follow **``ORCHESTRATOR.md``**, **``PROJECT.md``**, and **``MODELS.md``**."
        ) -join "`n"
        [System.IO.File]::WriteAllText($agentsDst, $agentsContent + "`n", $utf8NoBom)
        Write-Ok "Generated tailored AGENTS.md"
    }

    function Write-VendorMd([string]$FileName, [string]$Label, [bool]$IsLead, [bool]$IsWorker) {
        $dstPath = Join-Path $ResolvedProject $FileName
        if (-not $IsLead -and -not $IsWorker) {
            if ($OverwriteWorkflow -and (Test-Path $dstPath)) { Remove-Item -Force $dstPath }
            return
        }
        if (-not $OverwriteWorkflow -and (Test-Path $dstPath)) { return }
        if ($IsLead -and -not $IsWorker) {
            $lines = @(
                "# $FileName — $Label (Orchestrator)",
                "",
                "In this project, **$Label** is configured exclusively as the **Orchestrator (``lead``)**.",
                "- Follow **``ORCHESTRATOR.md``**, **``PROJECT.md``**, and **``MODELS.md``**."
            )
        } elseif (-not $IsLead -and $IsWorker) {
            $lines = @(
                "# $FileName — $Label (Implementer)",
                "",
                "In this project, **$Label** is configured exclusively as an **Implementer (``impl-t1..t3``)**.",
                "- Follow **``IMPLEMENTER.md``**, **``PROJECT.md``**, and your assigned **``.tasks/<task-id>.md``**."
            )
        } else {
            $lines = @(
                "# $FileName — $Label (Orchestrator & Implementer)",
                "",
                "In this project, **$Label** runs **both** Orchestrator (``lead``) and Implementer (``impl-t1..t3``) roles.",
                "1. **Task worktree (``wt-*`` / ``feat/*`` / ``.tasks/<id>.md``):** Follow **``IMPLEMENTER.md``** and **``PROJECT.md``**.",
                "2. **Base branch (``main`` / ``lead``):** Follow **``ORCHESTRATOR.md``**, **``PROJECT.md``**, and **``MODELS.md``**."
            )
        }
        [System.IO.File]::WriteAllText($dstPath, ($lines -join "`n") + "`n", $utf8NoBom)
        Write-Ok "Generated role-specific $FileName"
    }

    Write-VendorMd -FileName "CLAUDE.md" -Label "Claude Code" -IsLead ($ResolvedOrch -eq "claude") -IsWorker ($ResolvedWorker -eq "claude")
    Write-VendorMd -FileName "GEMINI.md" -Label "Gemini / Antigravity" -IsLead ($ResolvedOrch -in @("agy", "gemini")) -IsWorker ($ResolvedWorker -in @("agy", "gemini"))

    if ($SelectedClis -contains "claude") {
        $claudeDirDst = Join-Path $ResolvedProject ".claude"
        New-Item -ItemType Directory -Force -Path $claudeDirDst | Out-Null
        $claudeSettingsDst = Join-Path $claudeDirDst "settings.json"
        if ($OverwriteWorkflow -or -not (Test-Path $claudeSettingsDst)) {
            Copy-Item (Join-Path $NormalizedTemplateRoot ".claude\settings.json") $claudeSettingsDst -Force
            Write-Ok "Copied .claude\settings.json -> $claudeDirDst"
        }
    }

    if ($SelectedClis -contains "codex") {
        $codexDirDst = Join-Path $ResolvedProject ".codex"
        New-Item -ItemType Directory -Force -Path $codexDirDst | Out-Null
        $codexCfgDst = Join-Path $codexDirDst "config.toml"
        if ($OverwriteWorkflow -or -not (Test-Path $codexCfgDst)) {
            $codexCfg = @(
                "#:schema https://developers.openai.com/codex/config-schema.json",
                "# Scoped workspace-write sandbox for Herdr Git worktrees",
                'sandbox_mode = "workspace-write"',
                'approval_policy = "on-request"',
                ""
            ) -join "`n"
            [System.IO.File]::WriteAllText($codexCfgDst, $codexCfg, $utf8NoBom)
            Write-Ok "Generated .codex\config.toml -> $codexDirDst"
        }
    }
} else {
    Write-Ok "Target is the workflow template repo itself; skipping file copy."
}

Push-Location $ResolvedProject
try {
    if (-not (Test-Path ".git")) {
        $initRes = Invoke-Native { git init -b main }
        if (-not $initRes.Success) { throw "git init failed:`n$($initRes.Output)" }
        Write-Ok "Initialized Git repository on branch 'main'."
    }

    # Ensure at least one commit exists on HEAD so 'git worktree add' works immediately
    $headCheck = Invoke-Native { git rev-parse --verify HEAD }
    if (-not $headCheck.Success) {
        # Commit only the workflow files, never whatever else already sits in the folder (.env, keys, builds).
        $workflowFiles = @("ORCHESTRATOR.md", "IMPLEMENTER.md", "PROJECT.md", "MODELS.md", "AGENTS.md", "CLAUDE.md",
            "GEMINI.md", "justfile", ".gitignore", ".claude/settings.json", ".codex/config.toml") | Where-Object { Test-Path -LiteralPath $_ }
        if (-not $workflowFiles) { throw "No workflow files to commit in $ResolvedProject" }
        $addRes = Invoke-Native { git add -- $workflowFiles }
        if (-not $addRes.Success) { throw "git add failed:`n$($addRes.Output)" }
        $commitRes = Invoke-Native { git commit -m "chore: bootstrap multi-agent workflow" }
        if (-not $commitRes.Success) { throw "Initial git commit failed:`n$($commitRes.Output)" }
        Write-Ok "Created initial baseline commit on 'main' (required for git worktrees)."
    } else {
        Write-Ok "Git commit history verified."
    }

    New-Item -ItemType Directory -Force -Path ".tasks" | Out-Null
    $statusFile = ".tasks\STATUS.md"
    if (-not (Test-Path $statusFile)) {
        Set-Content -Path $statusFile -Encoding UTF8 -Value @"
# Task Ledger & Telemetry

| Task ID | Wave | Branch | Model / Tier | Gate Runs | Escalated? | Surviving Mutants | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
"@
        Write-Ok "Initialized local .tasks/STATUS.md ledger."
    }
} finally {
    Pop-Location
}

# ---------------------------------------------------------------------------
# 6. Open Project Space & 'lead' Orchestrator Tab in herdr-app (Option A)
# ---------------------------------------------------------------------------
Write-Step "6/6 Launching project Space in Herdr App"

if ([string]::IsNullOrWhiteSpace($SpaceName)) {
    $SpaceName = (Split-Path $ResolvedProject -Leaf).ToLowerInvariant() -replace '[^a-z0-9_-]', '-'
}

if ($NoLaunchApp) {
    Write-Ok "Skipped launching herdr-app (-NoLaunchApp). Start anytime with: hc run --keep --name lead --cwd `"$ResolvedProject`" lead"
    return
}

$bootPrompt = "Read ORCHESTRATOR.md, PROJECT.md, and MODELS.md, and run 'hc --skill' once. Inspect this repo, let me know if PROJECT.md or justfile need any stack adjustments, and confirm you are ready as Orchestrator."

$windowReady = $false
if (-not (Get-Process -Name "herdr-app" -ErrorAction SilentlyContinue)) {
    Write-Host "  ... Starting herdr-app window..." -ForegroundColor DarkGray
    Start-Process -FilePath $HerdrBins["herdr-app"]
}
for ($i = 0; $i -lt 30; $i++) {
    $st = Invoke-Native { herdr-app status }
    if ($st.Success -and $st.Output -match '"layout"\s*:') {
        $windowReady = $true
        break
    }
    Start-Sleep -Milliseconds 500
}

if ($windowReady) {
    $skillshareLayout = Join-Path $HOME ".config\herdr-app\layouts\herdr-skillshare.json"
    if (Test-Path $skillshareLayout) {
        $layoutPayload = ConvertTo-NativeJsonArg '{"name":"herdr-skillshare"}'
        [void](Invoke-Native { herdr-app do layout.switch $layoutPayload })
        Write-Ok "Active layout ensured: herdr-skillshare"
    }

    $lsRes = Invoke-Native { herdr-app ls }
    $lsObj = if ($lsRes.Success -and $lsRes.Output -match '^\s*\{') { $lsRes.Output | ConvertFrom-Json } else { $null }
    $existingSpace = if ($lsObj -and $lsObj.spaces) {
        $lsObj.spaces | Where-Object { $_.name -eq $SpaceName -or $_.folder -eq $ResolvedProject } | Select-Object -First 1
    } else { $null }

    if ($existingSpace) {
        $selPayload = ConvertTo-NativeJsonArg (@{ id = $existingSpace.id } | ConvertTo-Json -Compress)
        [void](Invoke-Native { herdr-app do space.select $selPayload })
        Write-Ok "Focused existing Space '$($existingSpace.name)' ($($existingSpace.id)) in herdr-app."
    } else {
        $leadArgv = switch ($ResolvedOrch) {
            "claude" { @("claude", "--model", "opus", "--effort", "high") }
            "codex"  { @("codex", "--no-daemon", "-c", 'model_reasoning_effort="high"') }
            default  { @($ResolvedOrch) }
        }
        $payload = @{
            name   = $SpaceName
            folder = $ResolvedProject
            tab    = "lead"
            argv   = $leadArgv
            task   = $bootPrompt
        } | ConvertTo-Json -Compress

        # Paths and the codex argv carry backslashes and \" sequences, so a plain '"' -> '\"' swap is not enough.
        $escapedPayload = ConvertTo-NativeJsonArg $payload
        $spaceRes = Invoke-Native { herdr-app do space.new $escapedPayload }
        if (-not $spaceRes.Success -or -not $spaceRes.Output -or $spaceRes.Output -match '"error"\s*:') {
            throw "Failed to create space '$SpaceName' in herdr-app:`n$($spaceRes.Output)"
        }
        Write-Ok "Opened Space '$SpaceName' (tab: 'lead', agent: '$ResolvedOrch') in herdr-app!"
    }
} else {
    Write-Warn "herdr-app window IPC is not open; registering Space & 'lead' directly in herdr-core so Herdr adopts it automatically..."
    $termName = ("lead-$SpaceName" -replace '[^a-z0-9_-]', '-').Substring(0, [Math]::Min(32, "lead-$SpaceName".Length))
    $hcRes = Invoke-Native {
        hc run --bg --keep --outlive-parent --name $termName --cwd $ResolvedProject `
            --label "herdr.space=sp-$SpaceName" --label "herdr.tab=tb-$SpaceName-lead" `
            lead $bootPrompt
    }
    if (-not $hcRes.Success) {
        throw "Failed to register '$termName' in herdr-core:`n$($hcRes.Output)"
    }
    Write-Ok "Registered persistent Space '$SpaceName' ($termName) in herdr-core! Open Herdr anytime to see it."
}

Write-Host "`nSetup complete! Switch to your Herdr window — 'lead' is booting in $ResolvedProject." -ForegroundColor Green
