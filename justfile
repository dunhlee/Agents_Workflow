# Multi-agent deterministic quality gates & worktree lifecycle (Rust default; adapt per PROJECT.md).
# Requires: cargo-nextest, cargo-llvm-cov, cargo-mutants, diff-cover (sccache recommended).
# The gate recipes below run in Windows PowerShell; on macOS/Linux use the POSIX-sh justfile that
# Workflow Studio generates for each project (`just gui` installs the mod on every platform).

set windows-shell := ["powershell.exe", "-NoProfile", "-Command"]
set script-interpreter := ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]

base := "main"
cov_threshold := "100"
allow_escapes := "false"
escape_regex := '#!?\[allow\(|unsafe\b|\.unwrap\(\)|\.expect\(|panic!\(|todo!\(|dbg!\(|mutants::skip|//\s*mutants:skip'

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

    # A. Contract tests are immutable. Reference: tag contract/<id> (pinned by the Orchestrator), else the
    #    FIRST `contract:` commit on this branch, so a later `contract:` commit cannot re-baseline them.
    $branch = "$(git symbolic-ref -q --short HEAD)".Trim()
    $contractSha = "$(git rev-parse -q --verify "refs/tags/contract/$($branch -replace '^feat/', '')^{commit}")".Trim()
    if (-not $contractSha) {
        $contractSha = "$(git log --reverse --format=%H --grep='^contract:' "$mb..HEAD" | Select-Object -First 1)".Trim()
    }
    if ($contractSha) {
        $contractFiles = @(git diff-tree --no-commit-id --name-only -r $contractSha -- tests/)
        if ($contractFiles.Count -gt 0) {
            git diff --quiet --no-ext-diff $contractSha -- $contractFiles
            if ($LASTEXITCODE -ne 0) {
                Write-Error "Contract tests changed since $contractSha (they are immutable; add new tests in new files):`n$((git diff --stat --no-ext-diff $contractSha -- $contractFiles) -join "`n")"
                exit 1
            }
        }
    }
    # B. Tests in tests/ are never weakened, deleted or #[ignore]d after the contract (or the merge-base).
    #    After `just wt-sync` rebases the branch, the tag still names the pre-rebase commit, so compare with
    #    the contract commit as it now sits on this branch; base-branch test changes then stay out.
    $ref = $mb
    if ($contractSha) {
        git merge-base --is-ancestor $contractSha HEAD
        if ($LASTEXITCODE -eq 0) {
            $ref = $contractSha
        } else {
            $onBranch = "$(git log --reverse --format=%H --grep='^contract:' "$mb..HEAD" | Select-Object -First 1)".Trim()
            if ($onBranch) { $ref = $onBranch }
        }
    }
    if (Test-Path "tests") {
        $testDiff = git diff --no-ext-diff --unified=0 $ref -- tests/
        $tampered = $testDiff | Where-Object { $_ -match '^-[^-]' -or $_ -match '^\+.*#\[ignore' }
        if ($tampered) {
            Write-Error "Test immutability violation relative to $ref ('tests/' lines removed or #[ignore] added):`n$($tampered -join "`n")"
            exit 1
        }
    }

    # C. Scan added lines in src/ (excluding #[cfg(test)] blocks) for unauthorized escape hatches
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

# Task ids arrive as exported `$id` parameters (read from $env:id, never spliced into script text) and are
# validated first, so an id cannot inject PowerShell or escape `../wt-<id>`.

# Create an isolated worktree for a task (`just wt-new auth-token`)
[script]
wt-new $id:
    $ErrorActionPreference = "Stop"
    $id = $env:id
    if ($id -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$') { Write-Error "invalid task id '$id' (use letters, digits, . _ -)"; exit 1 }
    $wt = "../wt-$id"
    git worktree add $wt -b "feat/$id" {{base}}
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    New-Item -ItemType Directory -Force -Path "$wt/.tasks" | Out-Null
    Write-Host "Created worktree $wt on branch feat/$id"

# Rebase a task worktree onto latest base branch and run fast checks before merge
[script]
wt-sync $id:
    $ErrorActionPreference = "Stop"
    $id = $env:id
    if ($id -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$') { Write-Error "invalid task id '$id' (use letters, digits, . _ -)"; exit 1 }
    Push-Location "../wt-$id"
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
wt-clean $id:
    $ErrorActionPreference = "Stop"
    $id = $env:id
    if ($id -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$') { Write-Error "invalid task id '$id' (use letters, digits, . _ -)"; exit 1 }
    $wt = "../wt-$id"
    if (Test-Path -LiteralPath "$wt/target") {
        Remove-Item -LiteralPath "$wt/target" -Recurse -Force -ErrorAction SilentlyContinue
    }
    git worktree remove $wt
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    git branch -d "feat/$id"
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $ErrorActionPreference = "Continue"
    git tag -d "contract/$id" 2>&1 | Out-Null
    exit 0

# ---- Workflow Studio repo only: Setup-HerdrProject.ps1 leaves this line and everything below out of projects ----

# Install Herdr templates (`impl-t1`, `impl-t2`, `impl-t3`) and default config into %APPDATA%\herdr-core
[windows]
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

# Full Option A project bootstrap (Windows only): verifies Claude & Gemini auth, installs Herdr templates, scaffolds repo, and opens herdr-app
[windows]
project-init path=".":
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "{{justfile_directory()}}/Setup-HerdrProject.ps1" -ProjectPath "{{path}}"

# Install/update the native Workflow Studio GUI mod and open it inside Herdr
[windows]
gui:
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "{{justfile_directory()}}/install.ps1"

# Install/update the native Workflow Studio GUI mod and open it inside Herdr (macOS / Linux)
[unix]
gui:
    sh "{{justfile_directory()}}/install.sh"
