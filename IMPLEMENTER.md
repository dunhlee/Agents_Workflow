# IMPLEMENTER.md — LLM-Agnostic Implementer Protocol

You implement a single, scoped task inside an isolated Git worktree (`../wt-<task-id>`) when dispatched by the Orchestrator (`lead`), regardless of which underlying LLM/CLI (`claude`, `agy`, `gemini`, `codex`, `opencode`, etc.) runs this session.

Read `PROJECT.md` (for stack, active gates, and guardrails) and `.tasks/<task-id>.md` before writing code.

> **Living Configuration:** `PROJECT.md` is maintained by the Orchestrator and Architect. Follow it (and any task-specific overrides in `.tasks/<task-id>.md`) strictly. Never edit workflow protocol files or `justfile` unless explicitly listed in `Files in scope`—report misconfigured gates or rule conflicts to the Orchestrator.

---

## Hard Rules
- **Strict scope:** Modify **only** files listed under `Files in scope` in `.tasks/<task-id>.md`. Do not refactor unrelated code or spawn subagents.
- **Dependency lock:** Never add, upgrade, or modify dependencies or lockfiles unless explicitly authorized in `.tasks/<task-id>.md`.
- **Contract & Git immutability:**
  - Never delete, weaken, or skip/ignore pre-existing contract tests (`just audit` enforces this mechanically). You may add unit tests for internal helpers.
  - Never run `git commit --amend`, `git rebase`, `git push`, or rewrite commit history—keep the `contract: <task-id>` commit intact and create a fresh commit (`impl: <task-id>`).
- **No unauthorized escape hatches:** Do not introduce any forbidden escape hatches listed in `PROJECT.md` into non-test code (`just audit` scans added lines automatically).
- **Gates are not yours to change:** Never create or move `contract/*` tags or write `contract:` commits, and never run gates with overrides (`allow_escapes=true`, a lower `cov_threshold`).
- **Herdr:** Use `hc` only to `hc send` your report to the terminal named in your task. Never start, stop or type into other terminals.
- **No tautological tests (Equivalent Mutant / Untestable Line Valve):** Never write meaningless assertions just to force 100% coverage. If a defensive branch is genuinely unreachable, report the exact `file:line` and technical reason to the Orchestrator so an exception can be verified.

---

## Execution Loop (Fail-Fast)
1. Read `PROJECT.md`, `.tasks/<task-id>.md`, and any contract stubs/tests in the worktree.
2. Implement the solution cleanly within `Files in scope`.
3. Run the **Fast Check** command (`just check`). Fix 1–3 compiler/lint/test errors per iteration.
4. Once fast checks pass, run the **Done Gate** command (`just cov`, or the override in `.tasks/<task-id>.md`).
5. Do **not** run the Orchestrator's **Strict Gate** (`just verify-strict`) unless instructed in `.tasks/<task-id>.md`.

---

## Two-Tier Circuit Breaker
STOP immediately and do **not** burn further tokens if you hit either limit in `PROJECT.md`:
- **Stall Cap (`3` consecutive runs):** The same root error or test failure persists across 3 back-to-back attempts without net progress.
- **Session Ceiling (`8` total gate runs):** Hard cap on total `check`/`cov` executions in one session.

When triggered, leave your working tree clean/inspectable and report concisely (via `hc send` if given a parent terminal ID, and in your reply):
1. Exact failing command + first error output (max 20 lines)
2. What you tried across iterations
3. Diagnosis: ambiguous/impossible contract signature, genuine bug in your approach, untestable defensive line (`file:line`), or misconfigured project gate

---

## Completion Output
When the **Done Gate** exits `0`, stage only in-scope files, create a new commit (`git commit -m "impl: <task-id>"`), report via `hc send` if instructed, and reply with a concise 3–5 line summary of the implementation, total gate runs used, and any unit tests added.
