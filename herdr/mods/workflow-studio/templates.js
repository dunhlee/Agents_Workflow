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
  if (k === "antigravity" || k === "agy") return ["agy"];
  if (k === "codex") return ["codex", "--no-daemon", "-c", 'model_reasoning_effort="high"'];
  if (Array.isArray(runArgv) && runArgv.length > 0) return [...runArgv];
  return [k];
}

function makeTpl(desc, cmd, body) {
  return ["---", "description: " + desc, "command: " + cmd, "---", "", body, ""].join("\n");
}

export function buildHerdrTemplates(roles, programMap = {}) {
  const argvOf = (k) => (programMap[k] && programMap[k].run) ? programMap[k].run : null;
  const leadCmd = commandForAgent(roles.lead, "lead", argvOf(roles.lead));
  const t1Cmd = commandForAgent(roles.t1, "t1", argvOf(roles.t1));
  const t2Cmd = commandForAgent(roles.t2, "t2", argvOf(roles.t2));
  const t3Cmd = commandForAgent(roles.t3, "t3", argvOf(roles.t3));

  const implBody = "Your role is **Implementer**. Follow `IMPLEMENTER.md` and `PROJECT.md` strictly. Do not spawn subagents, amend commits, or run `just verify-strict`. Complete only the scoped task below, run the Done Gate, commit (`impl: <task-id>`), and report back via `hc send` as instructed.";

  return {
    "lead.md": makeTpl(
      "Orchestrator (lead) - coordinates specs, worktrees, Herdr workers, and strict gates",
      leadCmd,
      "Your role is **Orchestrator**. Read `ORCHESTRATOR.md`, `PROJECT.md`, and `MODELS.md` first, and run `hc --skill` once so you know how to dispatch and wait on `impl-t1`, `impl-t2`, and `impl-t3` workers via `hc`. Do not write production implementation code unless asked by the Architect."
    ),
    "impl-t1.md": makeTpl("Tier 1 Implementer (Low effort) - mechanical lint fixes and boilerplate", t1Cmd, implBody),
    "impl-t2.md": makeTpl("Tier 2 Implementer (Medium effort, default) - scoped feature work", t2Cmd, implBody),
    "impl-t3.md": makeTpl("Tier 3 Implementer (High effort, escalation) - complex logic and recovery", t3Cmd, implBody),
  };
}

function stackDetails(stack) {
  if (stack === "typescript") {
    return {
      label: "TypeScript",
      escapes: "`any`, `as unknown as`, `@ts-ignore`, `@ts-expect-error`, `eslint-disable`",
      wiring: "`package.json`, `pnpm-lock.yaml` / `package-lock.json`, `src/index.ts`",
      gitignore: "node_modules/\ndist/\ncoverage/\n.tasks/STATUS.md\n.tasks/*.log\n",
      justCheck: "    pnpm run lint\n    pnpm exec tsc --noEmit\n    pnpm test -- --run",
      justCov: "    pnpm test -- --run --coverage",
      justStrict: "    just cov",
    };
  }
  if (stack === "python") {
    return {
      label: "Python",
      escapes: "`# type: ignore`, `# noqa`, `# pragma: no cover`, bare `except:`, `eval(`",
      wiring: "`pyproject.toml`, `uv.lock` / `requirements.txt`, `src/__init__.py`",
      gitignore: "__pycache__/\n.venv/\n.pytest_cache/\n.coverage\ncoverage.xml\n.tasks/STATUS.md\n.tasks/*.log\n",
      justCheck: "    ruff format --check .\n    ruff check .\n    pytest -q",
      justCov: "    pytest --cov --cov-report=xml -q\n    diff-cover coverage.xml --compare-branch={{base}} --fail-under={{cov_threshold}}",
      justStrict: "    just cov",
    };
  }
  if (stack === "go") {
    return {
      label: "Go",
      escapes: "`//nolint`, `panic(`, `unsafe.Pointer`",
      wiring: "`go.mod`, `go.sum`, `main.go`",
      gitignore: "bin/\ncoverage.out\n.tasks/STATUS.md\n.tasks/*.log\n",
      justCheck: "    go vet ./...\n    go test ./...",
      justCov: "    go test -race -coverprofile=coverage.out ./...",
      justStrict: "    just cov",
    };
  }
  if (stack === "general") {
    return {
      label: "General / Polyglot",
      escapes: "stack-specific lint/type suppressions without Architect approval",
      wiring: "top-level dependency manifests and shared entrypoint barrels",
      gitignore: ".tasks/STATUS.md\n.tasks/*.log\n",
      justCheck: '    @echo "Configure project lint + test commands in justfile check recipe"',
      justCov: "    just check",
      justStrict: "    just cov",
    };
  }
  return {
    label: "Rust",
    escapes: "`#[allow(...)`, `unsafe`, `.unwrap()`, `.expect(...)`, `panic!(...)`, `todo!()`, `dbg!(...)`, `// mutants:skip`",
    wiring: "`Cargo.toml`, `Cargo.lock`, `src/lib.rs`, `src/main.rs`",
    gitignore: "/target/\n/mutants.out*/\n*.lcov\n*.profraw\n/.tasks/STATUS.md\n/.tasks/*.log\n",
    justCheck: "    cargo fmt --all -- --check\n    cargo clippy --all-targets --all-features --locked --quiet --message-format=short -- -D warnings\n    cargo nextest run --locked --status-level fail --final-status-level fail",
    justCov: "    cargo llvm-cov nextest --locked --lcov --output-path target/lcov.info --quiet\n    diff-cover target/lcov.info --compare-branch={{base}} --fail-under={{cov_threshold}}",
    justStrict: "    git diff $(git merge-base {{base}} HEAD) --output=target/branch.diff\n    cargo mutants --in-diff target/branch.diff --test-tool nextest --output target/mutants",
  };
}

// Builds a vendor-specific entrypoint file (e.g., CLAUDE.md or GEMINI.md) tailored to the exact role(s)
// that vendor fills in this project!
function buildVendorEntrypointMd(fileName, vendorLabel, isLead, isWorker) {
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
    "2. **Base branch (`main` / launched as `lead`):** You are the **Orchestrator** -> follow **`ORCHESTRATOR.md`**, **`PROJECT.md`**, and **`MODELS.md`**.",
    "",
  ].join("\n");
}

export function buildProjectFiles({ stack, rigor, roles, programMap = {}, isWindows }) {
  const s = stackDetails(stack);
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

  const justfile = [
    "# Multi-agent deterministic quality gates & worktree lifecycle (" + s.label + ", " + rigor + " profile).",
    shellHeader,
    "",
    'base := "main"',
    'cov_threshold := "' + covTarget + '"',
    "",
    "# 1. Fast inner loop while implementing",
    "check:",
    s.justCheck,
    "",
    "# 2. Zero-token contract test immutability check",
    "audit:",
    '    mb=$(git merge-base {{base}} HEAD) && csha=$(git log "$$mb..HEAD" --grep="^contract:" --format="%H" -n 1) && if [ -n "$$csha" ] && [ -d tests ]; then if git diff --unified=0 "$$csha" -- tests/ | grep -E "^(---|-[^-]|\\+.*ignore)" >/dev/null; then echo "Contract test immutability violation relative to $$csha"; exit 1; fi; fi',
    "",
    "# 3. Worker done gate",
    "cov: check audit",
    rigor === "Rapid" ? '    @echo "Rapid profile: check + audit passed"' : s.justCov,
    "",
    "# 4. Strict orchestrator gate before Architect handoff",
    "verify-strict: cov",
    rigor === "Strict" ? s.justStrict : '    @echo "Non-Strict profile: cov passed"',
    "",
    "# Create an isolated worktree for a task (just wt-new auth-token)",
    "wt-new id:",
    '    git worktree add "../wt-{{id}}" -b "feat/{{id}}" {{base}}',
    '    mkdir -p "../wt-{{id}}/.tasks"',
    "",
    "# Rebase a task worktree onto latest base branch and run fast checks before merge",
    "wt-sync id:",
    '    cd "../wt-{{id}}" && git rebase {{base}} && just check',
    "",
    "# Remove a merged task worktree and its local feature branch",
    "wt-clean id:",
    '    rm -rf "../wt-{{id}}/target" 2>/dev/null || true',
    '    git worktree remove "../wt-{{id}}"',
    '    git branch -d "feat/{{id}}"',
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
    "- **Base Branch:** `main`",
    "- **Task Size Target:** `50-200 LOC`",
    "- **Isolation Strategy:** `git worktree` per parallel task (`just wt-new <task-id>`)",
    "- **Dispatch Runner:** `Herdr` (`hc` templates: `lead`, `impl-t1`, `impl-t2`, `impl-t3`)",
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
    "- **Shared Wiring Files (Orchestrator commits on `main` before parallel waves):** " + s.wiring,
    "- **Circuit Breaker Limits:** `3` consecutive stalls on the same error · `8` total gate runs per session",
    "",
    "## Architect Preferences",
    "- **Approval Checkpoints:** Pause for Architect sign-off before spawning workers when introducing new modules, public APIs/interfaces, external dependencies, or protocol edits.",
    "- **Direct Orchestrator Edits:** Orchestrator may edit docs, `.tasks/*`, `justfile`, and shared wiring stubs directly, delegating feature implementation to Implementer workers.",
    "",
  ].join("\n");

  const modelsMd = [
    "# MODELS.md — Active Fleet Routing",
    "",
    "*Configured for Orchestrator: **" + leadLabel + "** · Workers: **" + workerSummary + "***",
    "",
    "| Role / Herdr Template | Agent | Command | Responsibility |",
    "| :--- | :--- | :--- | :--- |",
    "| **Architect** | Human | — | Goals, invariants, module boundaries, merge approval |",
    "| **Orchestrator (`lead`)** | " + leadLabel + " | `" + leadCmd + "` | Wave/DAG specs, contract tests, `hc` dispatch, strict gate & review |",
    "| **Tier 1 (`impl-t1`)** | " + displayNameForAgent(roles.t1, programMap) + " | `" + t1Cmd + "` | Mechanical lint/format fixes, boilerplate, simple coverage branches |",
    "| **Tier 2 (`impl-t2`)** | " + displayNameForAgent(roles.t2, programMap) + " | `" + t2Cmd + "` | Default workhorse for scoped feature tasks against contract tests |",
    "| **Tier 3 (`impl-t3`)** | " + displayNameForAgent(roles.t3, programMap) + " | `" + t3Cmd + "` | Circuit-breaker escalation, concurrency, complex logic |",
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
    "2. **Orchestrator (`lead`):** If you are on `main` or launched as `lead` to coordinate with the Human Architect, follow **`ORCHESTRATOR.md`**, **`PROJECT.md`**, and **`MODELS.md`**.",
    "",
  ].join("\n");

  const files = {
    "ORCHESTRATOR.md": buildOrchestratorMd(leadLabel, workerSummary),
    "IMPLEMENTER.md": buildImplementerMd(leadLabel, workerSummary),
    "PROJECT.md": projectMd,
    "MODELS.md": modelsMd,
    "AGENTS.md": agentsMd,
    "justfile": justfile,
    ".gitignore": s.gitignore,
  };

  // Generate vendor-specific entrypoint .md files ONLY for the agents actually selected,
  // with exact role binding (Orchestrator-only, Implementer-only, or Dual-role)!
  const isClaudeLead = leadKey === "claude";
  const isClaudeWorker = uniqueWorkers.includes("claude");
  if (isClaudeLead || isClaudeWorker) {
    files["CLAUDE.md"] = buildVendorEntrypointMd("CLAUDE.md", "Claude Code", isClaudeLead, isClaudeWorker);
    files[".claude/settings.json"] = JSON.stringify({
      permissions: {
        allow: [
          "Read", "Edit", "Write", "Glob", "Grep",
          "Bash(just check*)", "Bash(just audit*)", "Bash(just cov*)", "Bash(just wt-*)",
          "Bash(git status*)", "Bash(git diff*)", "Bash(git log*)", "Bash(git add *)", "Bash(git commit -m *)",
          "Bash(hc *)",
        ],
        deny: ["Bash(git reset --hard*)"],
      },
    }, null, 2) + "\n";
  }

  const isGemKey = (k) => k === "antigravity" || k === "agy" || k === "gemini";
  const isGemLead = isGemKey(leadKey);
  const isGemWorker = uniqueWorkers.some(isGemKey);
  if (isGemLead || isGemWorker) {
    const gemLabel = (leadKey === "gemini" || uniqueWorkers.includes("gemini")) ? "Gemini CLI" : "Antigravity (Gemini)";
    files["GEMINI.md"] = buildVendorEntrypointMd("GEMINI.md", gemLabel, isGemLead, isGemWorker);
  }

  const isCopilotLead = leadKey === "copilot";
  const isCopilotWorker = uniqueWorkers.includes("copilot");
  if (isCopilotLead || isCopilotWorker) {
    files[".github/copilot-instructions.md"] = buildVendorEntrypointMd("copilot-instructions.md", "GitHub Copilot", isCopilotLead, isCopilotWorker);
  }

  const isCodexLead = leadKey === "codex";
  const isCodexWorker = uniqueWorkers.includes("codex");
  if (isCodexLead || isCodexWorker) {
    files[".codex/config.toml"] = [
      "#:schema https://developers.openai.com/codex/config-schema.json",
      "# Scoped workspace-write sandbox for Herdr Git worktrees",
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

  return { files, obsoleteFiles };
}
