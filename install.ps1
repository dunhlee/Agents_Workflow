<#
.SYNOPSIS
    One-line installer for Workflow Studio inside Herdr (Windows).
    Works both locally (`.\install.ps1`) and remotely via PowerShell:
      irm https://raw.githubusercontent.com/<owner>/<repo>/main/install.ps1 | iex
#>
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

# Ensure Git for Windows' POSIX sh.exe is on User PATH (required by Herdr templates)
$gitCmd = Get-Command "git" -ErrorAction SilentlyContinue
if ($gitCmd) {
    $gitBin = Join-Path (Split-Path (Split-Path $gitCmd.Source -Parent) -Parent) "bin"
    if (Test-Path (Join-Path $gitBin "sh.exe")) {
        $uPath = [Environment]::GetEnvironmentVariable("Path", "User")
        if ($uPath -notlike "*$gitBin*") {
            [Environment]::SetEnvironmentVariable("Path", "$uPath;$gitBin", "User")
        }
        $env:Path = "$env:Path;$gitBin"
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
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        $tempDir = Join-Path $env:TEMP "workflow-studio-$(Get-Random)"
        New-Item -ItemType Directory -Force -Path $tempDir | Out-Null
        $tarPath = Join-Path $tempDir "repo.tar.gz"
        $url = "https://codeload.github.com/$RepoSlug/tar.gz/refs/heads/$RepoRef"
        Write-Host "Downloading Workflow Studio from github.com/$RepoSlug ($RepoRef)…" -ForegroundColor Cyan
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
    Write-Host "Starting Herdr…" -ForegroundColor Cyan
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
if ($ready) {
    [void](& herdr-app do mod.open '{\"name\":\"workflow-studio\"}' 2>&1 | Out-String)
    Write-Host "[OK] Opened Workflow Studio inside Herdr!" -ForegroundColor Green
} else {
    Write-Host "[!] Open Herdr and press Ctrl+Shift+P -> 'Workflow Studio: New / Setup Project…'" -ForegroundColor Yellow
}
