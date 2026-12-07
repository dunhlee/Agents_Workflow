# Multi-agent deterministic quality gates & worktree lifecycle (Rust default; adapt per PROJECT.md).
# Requires: cargo-nextest, cargo-llvm-cov, cargo-mutants, diff-cover (sccache recommended).

set windows-shell := ["powershell.exe", "-NoProfile", "-Command"]
set script-interpreter := ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]

base := "main"
cov_threshold := "100"
allow_escapes := "false"
escape_regex := '#\[allow\(|unsafe\b|\.unwrap\(\)|\.expect\(|panic!\(|todo!\(|dbg!\(|//\s*mutants:skip'

# 1. Fast inner loop while implementing (fmt + strict clippy + nextest failures only)
check:
    cargo fmt --all -- --check
    cargo clippy --all-targets --all-features --locked --quiet --message-format=short -- -D warnings
    cargo nextest run --locked --status-level fail --final-status-level fail

# 2. Zero-token guardrail audit (contract test immutability + non-test escape hatches)
[script]
audit:
    $ErrorActionPreference = "Stop"
    $mb = (git merge-base {{base}} HEAD).Trim()

    # A. Verify pre-existing contract tests in tests/ were not weakened, deleted, or #[ignore]d
    $contractSha = (git log "$mb..HEAD" --grep="^contract:" --format="%H" -n 1)
    if ($contractSha) {
        $contractSha = $contractSha.Trim()
        if (Test-Path "tests") {
            $testDiff = git diff --unified=0 $contractSha -- tests/
            $tampered = $testDiff | Where-Object { $_ -match '^-[^-]' -or $_ -match '^\+.*#\[ignore' }
            if ($tampered) {
                Write-Error "Contract test immutability violation relative to $contractSha ('tests/' modified or #[ignore] added):`n$($tampered -join "`n")"
                exit 1
            }
        }
    }

    # B. Scan added lines in src/ (excluding #[cfg(test)] blocks) for unauthorized escape hatches
    if ("{{allow_escapes}}" -ne "true" -and (Test-Path "src")) {
        $violations = @()
        $changedFiles = git diff --name-only --diff-filter=AM $mb -- "src/"
        foreach ($file in $changedFiles) {
            if (-not ($file -like "*.rs") -or -not (Test-Path $file)) { continue }
            $lines = Get-Content $file
            $testLines = New-Object 'System.Collections.Generic.HashSet[int]'
            $inCfgTest = $false
            $braceDepth = 0
            $startedBlock = $false
            for ($i = 0; $i -lt $lines.Count; $i++) {
                $ln = $lines[$i]
                if (-not $inCfgTest -and $ln -match '^\s*#\[cfg\(test\)\]') {
                    $inCfgTest = $true
                    $braceDepth = 0
                    $startedBlock = $false
                }
                if ($inCfgTest) {
                    [void]$testLines.Add($i + 1)
                    $opens = ([regex]::Matches($ln, '\{')).Count
                    $closes = ([regex]::Matches($ln, '\}')).Count
                    if ($opens -gt 0) { $startedBlock = $true }
                    $braceDepth += ($opens - $closes)
                    if ($startedBlock -and $braceDepth -le 0) {
                        $inCfgTest = $false
                    }
                }
            }

            $diffOut = git diff --unified=0 $mb -- $file
            $curLine = 0
            foreach ($dline in $diffOut) {
                if ($dline -match '^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@') {
                    $curLine = [int]$Matches[1]
                } elseif ($dline -match '^\+[^+]') {
                    $code = $dline.Substring(1)
                    if (-not $testLines.Contains($curLine) -and $code -notmatch '^\s*//' -and $code -match '{{escape_regex}}') {
                        $violations += "${file}:${curLine}: $($code.Trim())"
                    }
                    if (-not $testLines.Contains($curLine) -and $code -match '//\s*mutants:skip') {
                        $violations += "${file}:${curLine}: $($code.Trim())"
                    }
                    $curLine++
                }
            }
        }
        if ($violations.Count -gt 0) {
            Write-Error "Forbidden escape hatches found in non-test code:`n$($violations -join "`n")"
            exit 1
        }
    }

# 3. Worker done gate: checks + guardrail audit + diff line coverage
cov: check audit
    cargo llvm-cov nextest --locked --lcov --output-path target/lcov.info --quiet
    diff-cover target/lcov.info --compare-branch={{base}} --fail-under={{cov_threshold}}

# 4. Strict orchestrator gate before Architect handoff: cov + merge-base diff mutation testing
[script]
verify-strict: cov
    $ErrorActionPreference = "Stop"
    New-Item -ItemType Directory -Force -Path target | Out-Null
    $mb = (git merge-base {{base}} HEAD).Trim()
    git diff $mb --output=target/branch.diff
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    cargo mutants --in-diff target/branch.diff --test-tool nextest --output target/mutants
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# Create an isolated worktree for a task (`just wt-new auth-token`)
[script]
wt-new id:
    $ErrorActionPreference = "Stop"
    $wt = "../wt-{{id}}"
    git worktree add $wt -b "feat/{{id}}" {{base}}
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    New-Item -ItemType Directory -Force -Path "$wt/.tasks" | Out-Null
    Write-Host "Created worktree $wt on branch feat/{{id}}"

# Rebase a task worktree onto latest base branch and run fast checks before merge
[script]
wt-sync id:
    $ErrorActionPreference = "Stop"
    Push-Location "../wt-{{id}}"
    try {
        git rebase {{base}}
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        just check
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally {
        Pop-Location
    }

# Remove a merged task worktree and its local feature branch (`just wt-clean auth-token`)
[script]
wt-clean id:
    $ErrorActionPreference = "Stop"
    $wt = "../wt-{{id}}"
    if (Test-Path "$wt/target") {
        Remove-Item -Recurse -Force "$wt/target" -ErrorAction SilentlyContinue
    }
    git worktree remove $wt
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    git branch -d "feat/{{id}}"

# Install Herdr templates (`impl-t1`, `impl-t2`, `impl-t3`) and default config into %APPDATA%\herdr-core
[script]
herdr-setup:
    $ErrorActionPreference = "Stop"
    $cfgDir = Join-Path $env:APPDATA "herdr-core"
    $tplDir = Join-Path $cfgDir "templates"
    New-Item -ItemType Directory -Force -Path $tplDir | Out-Null
    Copy-Item "herdr/templates/*.md" $tplDir -Force
    $cfgFile = Join-Path $cfgDir "config.toml"
    if (-not (Test-Path $cfgFile)) {
        Copy-Item "herdr/config.toml" $cfgFile
        Write-Host "Created $cfgFile"
    }
    Write-Host "Installed Herdr templates to $tplDir. Run 'hc templates' to verify."

# Full Option A project bootstrap: verifies Claude & Gemini auth, installs Herdr templates, scaffolds repo, and opens herdr-app
project-init path=".":
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "{{justfile_directory()}}/Setup-HerdrProject.ps1" -ProjectPath "{{path}}"

# Install/update the native Workflow Studio GUI mod and open it inside Herdr
gui:
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "{{justfile_directory()}}/install.ps1"
