# MODELS.md — LLM-Agnostic Model Routing & Presets

This file is the **single source of truth** for which agent CLIs, models, and reasoning efforts fill each workflow role (`lead`, `impl-t1`, `impl-t2`, `impl-t3` in Herdr). Because role instructions live in `ORCHESTRATOR.md` and `IMPLEMENTER.md`, **any single-vendor or multi-vendor combination works out of the box**.

---

## Active Fleet Assignment

*Preset: `gemini-claude` (Change anytime via **Workflow Studio** in Herdr or `Setup-HerdrProject.ps1 -Preset <name>`)*

| Role / Herdr Template | Agent CLI / Model | Effort | Responsibility |
| :--- | :--- | :--- | :--- |
| **Architect** | Human | — | Goals, domain invariants, module boundaries, checkpoint & merge approval |
| **Orchestrator (`lead`)** | `agy` (or `claude` / `gemini` / `codex`) | High / Medium | Wave/DAG decomposition, contract tests, `hc` worker dispatch, strict gate & review |
| **Tier 1 (`impl-t1`)** | `claude --model haiku --effort low` | Low | Mechanical lint/format fixes, boilerplate, simple coverage branches |
| **Tier 2 (`impl-t2`)** | `claude --model sonnet --effort medium` | Medium | Default workhorse for scoped feature tasks against contract tests |
| **Tier 3 (`impl-t3`)** | `claude --model opus --effort high` | High | Circuit-breaker escalation, concurrency, lifetimes, security-critical logic |
| **Deterministic Gates** | Local toolchain (`justfile`) | Zero tokens | Format, lints, contract/escape-hatch audit, diff coverage, diff-scoped mutation testing |

---

## Built-In Fleet Presets

| Preset Name | `lead` (Orchestrator) | `impl-t1` (Low) | `impl-t2` (Med) | `impl-t3` (High) |
| :--- | :--- | :--- | :--- | :--- |
| **`claude-only`** | `claude --model opus --effort high` | `claude --model haiku --effort low` | `claude --model sonnet --effort medium` | `claude --model opus --effort high` |
| **`gemini-claude`** | `agy` *(or `gemini`)* | `claude --model haiku --effort low` | `claude --model sonnet --effort medium` | `claude --model opus --effort high` |
| **`gemini-only`** | `agy --effort high` | `agy --effort low` | `agy --effort medium` | `agy --effort high` |
| **`codex-only`** | `codex --no-daemon -c model_reasoning_effort="high"` | `codex --no-daemon -c model_reasoning_effort="low"` | `codex --no-daemon -c model_reasoning_effort="medium"` | `codex --no-daemon -c model_reasoning_effort="high"` |
| **`claude-codex`** | `claude --model opus --effort high` | `codex --no-daemon -c model_reasoning_effort="low"` | `codex --no-daemon -c model_reasoning_effort="medium"` | `codex --no-daemon -c model_reasoning_effort="high"` |
| **`opencode-only`** | `opencode` | `opencode` | `opencode` | `opencode` |

*(Note: Codex inside Herdr must always include `--no-daemon` so commands run inside Herdr's managed PTY.)*

---

## Continuous Telemetry & Model Re-Evaluation

1. **Live Telemetry (`.tasks/STATUS.md`):** Every merged task records **Template/Tier, Gate Runs, Escalation (Y/N), and Surviving Mutants**. If `impl-t2` escalations exceed ~20%, inspect task sizing or upgrade the Tier 2 model.
2. **New-Model Bake-Off:** When a new model releases, run 3 representative slices (mechanical, standard feature, tricky refactor) in isolated worktrees and score Done-gate pass rate, mutation survival rate, scope discipline, and effective cost per merged task before updating Herdr templates.
