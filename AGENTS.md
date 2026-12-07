# AGENTS.md — Multi-Agent Role Router (LLM-Agnostic)

This repository uses an **LLM-agnostic** multi-agent workflow powered by Herdr (`hc`) and deterministic `justfile` gates. Any coding agent (`claude`, `agy`, `gemini`, `codex`, `opencode`, `copilot`, `pi`) can fill **either** role—including single-vendor setups (e.g., Claude-only or Gemini-only).

## Determine Your Role First

1. **Implementer (`impl-t1` / `impl-t2` / `impl-t3`):**
   - If your prompt assigns a `.tasks/<task-id>.md` file, OR your current working directory is a task worktree (`wt-*` / git branch `feat/*`):
   - **Follow `IMPLEMENTER.md` and `PROJECT.md` strictly.** Do **not** act as Orchestrator or spawn subagents.

2. **Orchestrator (`lead`):**
   - If you are running on the base branch (`main`) or launched as `lead` to plan, decompose, dispatch, or review work with the Human Architect:
   - **Follow `ORCHESTRATOR.md`, `PROJECT.md`, and `MODELS.md`.**
