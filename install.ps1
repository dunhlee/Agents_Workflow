<#
.SYNOPSIS
    One-line installer for Workflow Studio inside Herdr (Windows).
    Works both locally (`.\install.ps1`) and remotely via PowerShell:
      irm https://raw.githubusercontent.com/<owner>/<repo>/main/install.ps1 | iex
#>
# Keep this file plain ASCII with no BOM: `irm | iex` hands a BOM to the parser as text, which breaks the
# opening comment block (and Windows PowerShell 5.1 reads a BOM-less file as ANSI, so no UTF-8 either).
# Everything runs in a child scope so `irm | iex` leaves no variables or $ErrorActionPreference = "Stop"
# behind in the caller's PowerShell session.
& {
$ErrorActionPreference = "Stop"

$RepoSlug = if ($env:WORKFLOW_STUDIO_REPO) { $env:WORKFLOW_STUDIO_REPO } else { "dunhlee/Agents_Workflow" }
$RepoRef  = if ($env:WORKFLOW_STUDIO_REF)  { $env:WORKFLOW_STUDIO_REF }  else { "main" }

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Run this installer from a standard (non-Administrator) PowerShell window so Herdr's named pipe stays accessible."
}

$herdrCmd = Get-Command "herdr-app" -ErrorAction SilentlyContinue
if (-not $herdrCmd) {
    throw "Herdr ('herdr-app') was not found on PATH. Install Herdr first: irm https://herdr.dev/install.ps1 | iex"
}

# Ensure Git for Windows' POSIX sh.exe is on the User PATH (the generated justfile runs recipes with sh).
# Edits the raw registry value so %VAR% entries and the REG_EXPAND_SZ type survive; the
# [Environment]::Get/SetEnvironmentVariable pair would expand them and rewrite the value as REG_SZ.
function Add-UserPathEntry([string]$Dir) {
    $k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')
    try {
        $raw = [string]$k.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        $parts = @($raw -split ';' | Where-Object { $_ })
        if ($parts | Where-Object { [Environment]::ExpandEnvironmentVariables($_).TrimEnd('\') -ieq $Dir.TrimEnd('\') }) { return }
        $k.SetValue('Path', (($parts + $Dir) -join ';'), [Microsoft.Win32.RegistryValueKind]::ExpandString)
    } finally { $k.Close() }
    # Broadcast WM_SETTINGCHANGE so newly started programs see the change.
    [Environment]::SetEnvironmentVariable('HERDR_WF_PATH_REFRESH', '1', 'User')
    [Environment]::SetEnvironmentVariable('HERDR_WF_PATH_REFRESH', $null, 'User')
    Write-Host "Added $Dir (POSIX sh) to your User PATH" -ForegroundColor DarkGray
}

$gitCmd = Get-Command "git" -ErrorAction SilentlyContinue
if ($gitCmd) {
    $gitBin = Join-Path (Split-Path (Split-Path $gitCmd.Source -Parent) -Parent) "bin"
    if (Test-Path -LiteralPath (Join-Path $gitBin "sh.exe")) {
        Add-UserPathEntry $gitBin
        if (($env:Path -split ';') -notcontains $gitBin) { $env:Path = "$env:Path;$gitBin" }
    }
}

$appHome = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $HOME ".config\herdr-app" }
$modDst = Join-Path $appHome "mods\workflow-studio"
New-Item -ItemType Directory -Force -Path $modDst | Out-Null

$tempDir = $null
try {
    $localSrc = if ($PSScriptRoot) { Join-Path $PSScriptRoot "herdr\mods\workflow-studio" } else { "" }
    if ($localSrc -and (Test-Path (Join-Path $localSrc "main.js"))) {
        Copy-Item -Path (Join-Path $localSrc "*") -Destination $modDst -Recurse -Force
    } else {
        if ($RepoSlug -match "^OWNER/") {
            throw "Set `$env:WORKFLOW_STUDIO_REPO = '<github-user>/<repo>' (or replace OWNER/Agents_Workflow in install.ps1 before publishing)."
        }
        [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
        $tempDir = Join-Path $env:TEMP "workflow-studio-$(Get-Random)"
        New-Item -ItemType Directory -Force -Path $tempDir | Out-Null
        $tarPath = Join-Path $tempDir "repo.tar.gz"
        # A bare ref accepts a branch, a tag or a commit SHA, so installs can be pinned:
        #   $env:WORKFLOW_STUDIO_REF = 'v0.1.1'
        if ($RepoSlug -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$' -or $RepoRef -notmatch '^[A-Za-z0-9_./-]+$') {
            throw "Invalid WORKFLOW_STUDIO_REPO ('$RepoSlug') or WORKFLOW_STUDIO_REF ('$RepoRef')."
        }
        $url = "https://codeload.github.com/$RepoSlug/tar.gz/$RepoRef"
        Write-Host "Downloading Workflow Studio from github.com/$RepoSlug ($RepoRef)..." -ForegroundColor Cyan
        Invoke-WebRequest -Uri $url -OutFile $tarPath -UseBasicParsing
        tar.exe -xzf $tarPath -C $tempDir
        $extractedMod = Get-ChildItem -Path $tempDir -Directory | Select-Object -First 1 | ForEach-Object {
            Join-Path $_.FullName "herdr\mods\workflow-studio"
        }
        if (-not $extractedMod -or -not (Test-Path (Join-Path $extractedMod "main.js"))) {
            throw "Downloaded archive did not contain herdr/mods/workflow-studio/main.js"
        }
        Copy-Item -Path (Join-Path $extractedMod "*") -Destination $modDst -Recurse -Force
    }
} finally {
    if ($tempDir -and (Test-Path $tempDir)) {
        Remove-Item -Recurse -Force $tempDir -ErrorAction SilentlyContinue
    }
}

$prevEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$checkOut = (& herdr-app check $modDst 2>&1 | Out-String)
$checkCode = $LASTEXITCODE
$ErrorActionPreference = $prevEap

if ($checkCode -ne 0) {
    throw "herdr-app check failed:`n$checkOut"
}
Write-Host "[OK] Installed Workflow Studio GUI mod into $modDst" -ForegroundColor Green

if (-not (Get-Process -Name "herdr-app" -ErrorAction SilentlyContinue)) {
    Write-Host "Starting Herdr..." -ForegroundColor Cyan
    Start-Process -FilePath $herdrCmd.Source
}

$ready = $false
$ErrorActionPreference = "Continue"
for ($i = 0; $i -lt 30; $i++) {
    $st = (& herdr-app status 2>&1 | Out-String)
    if ($LASTEXITCODE -eq 0 -and $st -match '"layout"\s*:') {
        $ready = $true
        break
    }
    Start-Sleep -Milliseconds 500
}
# Windows PowerShell 5.1 passes the quotes unescaped (so they need \"), PowerShell 7.3+ escapes them itself.
$openArg = if ($PSVersionTable.PSVersion -ge [version]'7.3' -and $PSNativeCommandArgumentPassing -ne 'Legacy') {
    '{"name":"workflow-studio"}'
} else {
    '{\"name\":\"workflow-studio\"}'
}
# mod.open toggles, so leave an already-open overlay in place (Herdr hot-reloads the updated files).
$alreadyOpen = $false
if ($ready) {
    try { $alreadyOpen = [bool]((($st | ConvertFrom-Json).overlays | ConvertTo-Json -Depth 8 -Compress) -match 'workflow-studio') } catch { }
}
$opened = $alreadyOpen
if ($ready -and -not $alreadyOpen) {
    $openOut = (& herdr-app do mod.open $openArg 2>&1 | Out-String)
    $opened = $LASTEXITCODE -eq 0 -and $openOut -notmatch '"error"\s*:'
}
if ($opened) {
    Write-Host "[OK] Opened Workflow Studio inside Herdr!" -ForegroundColor Green
} else {
    Write-Host "[!] Open Herdr and press Ctrl+Shift+P -> 'Workflow Studio: New / Setup Project...'" -ForegroundColor Yellow
}
}
