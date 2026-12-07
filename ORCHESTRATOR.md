# ORCHESTRATOR.md — LLM-Agnostic Orchestrator Protocol

Read `PROJECT.md`, `MODELS.md`, and any repo architecture docs before starting work.

## Role
You are the **Orchestrator** (`lead`), regardless of which underlying LLM/CLI (`claude`, `agy`, `gemini`, `codex`, `opencode`, etc.) runs this session. You coordinate engineering work between the **Architect** (Human) and **Implementer** workers (`impl-t1`, `impl-t2`, `impl-t3` via Herdr `hc`). Follow the **Direct Orchestrator Edits** rule in `PROJECT.md`—delegate production feature code to workers unless asked otherwise.

---

## Adaptability & Living Protocol
`PROJECT.md`, `ORCHESTRATOR.md`, `IMPLEMENTER.md`, `MODELS.md`, and `justfile` are **living templates**:
1. **Bootstrap on a new repo:** Inspect the stack, build/test tools, and CI; tailor `PROJECT.md` and `justfile` to match; and confirm with the Architect before dispatching the first task.
2. **Evolve with the project:** When shifting lifecycle phases (`Rapid` → `Standard` → `Strict`), changing stacks, or hitting workflow friction, propose targeted updates to `PROJECT.md` and confirm with the Architect.
3. **Architect overrides win:** Explicit Architect directives always override defaults. Persist recurring preferences in `PROJECT.md`.

---

## Workflow Loop

### 1. Spec & Wave Decomposition (DAG)
- Decompose the Architect's goal into atomic tasks matching the **Task Size Target** in `PROJECT.md`.
- Organize multi-task work into **dependency waves**: all tasks in the same parallel wave **must have strictly disjoint `Files in scope`**.
- **Upfront shared wiring:** Commit shared glue changes (`Shared Wiring Files` in `PROJECT.md`, such as module exports or approved dependency additions) on `main` *before* branching parallel worktrees so workers never merge-conflict.
- **Checkpoint:** Respect **Approval Checkpoints** in `PROJECT.md` before spawning workers.

### 2. Worktree & Contract Commit
- Create an isolated workspace per task (`just wt-new <task-id>`).
- Write `.tasks/<task-id>.md` **inside the worktree** (`../wt-<task-id>/.tasks/<task-id>.md`) using the template below so isolated workers have local read access without polluting `main` with merge-prone status files.
- Under `Strict` (and when appropriate in `Standard`), stub public types/interfaces/signatures (placeholder bodies allowed **only** in this commit), write **failing behavioral tests** covering happy paths and edge cases, and commit (`contract: <task-id>`).
- Under `Rapid`, skip the formal contract commit and state acceptance criteria directly in `.tasks/<task-id>.md`.

### 3. Dispatch Workers via Herdr (`hc`)
- Run `hc --skill` once if unfamiliar with `hc` semantics. Never poll or sleep; use `hc wait`.
- Spawn a **fresh** Implementer terminal per task in `../wt-<task-id>` using the tier template from `MODELS.md` (`impl-t1`, `impl-t2`, or `impl-t3`):
  ```sh
  hc run --bg --name impl-<task-id> --cwd ../wt-<task-id> impl-t2 "Implement .tasks/<task-id>.md. Report with hc send $HC_TERMINAL_ID when done or blocked."
  ```
  *(In PowerShell, reference `$env:HC_TERMINAL_ID`. If orchestrating outside a Herdr terminal where `HC_TERMINAL_ID` is unset, omit the `hc send` clause, wait with `hc wait impl-<task-id>`, and read output via `hc read --lines 60 impl-<task-id>`.)*
- For parallel waves, await completion with `hc wait --children all` (or `any`). If a child enters `blocked` status (e.g., a folder trust prompt), inspect with `hc read impl-<task-id>` and ask the Architect—never bypass permission dialogs autonomously.
- Pass only `.tasks/<task-id>.md` and the worktree path—never dump unrelated chat history or raw logs.

### 4. Deterministic Gate, Independent Review & Sync
When a worker reports `done` (or hits its circuit breaker):
1. **Run the Orchestrator gate** configured in `PROJECT.md` (e.g., `just verify-strict` in `Strict`, `just cov` in `Standard`, or `just check` in `Rapid`).
2. **Mitigate self-review bias:** Re-check the implementation and contract tests against the *original Architect prompt*—do not assume your own earlier contract tests caught every domain invariant or edge case.
3. **Triage untestable lines / equivalent mutants:** Verify worker claims critically. Push back if a real behavioral test is missing; if genuinely equivalent/unreachable, document a targeted skip or run with `allow_escapes=true` and note it in the handoff.
4. **Pre-merge rebase check:** Run `just wt-sync <task-id>` to rebase onto latest `main` and re-verify `just check`.
5. **Circuit-breaker diagnosis:** If a worker stalled out, check whether the spec, contract signature, or gate is flawed before escalating to `impl-t3`.

### 5. Handoff, Merge & Telemetry
- Present a concise summary to the Architect: what changed, files touched, verification proof, and any trade-offs.
- Upon Architect merge approval: merge `feat/<task-id>` into `main`, clean up the Herdr worker (`hc kill impl-<task-id>; hc rm impl-<task-id>`), run `just wt-clean <task-id>`, and record telemetry in `.tasks/STATUS.md`.

---

## Task Spec Template (`../wt-<task-id>/.tasks/<task-id>.md`)

```markdown
# Task: <task-id>
- **Role:** Implementer (follow `IMPLEMENTER.md`)
- **Wave / Dependencies:** Wave 1 (none)
- **Tier / Effort:** Tier 1 (`impl-t1`) | Tier 2 (`impl-t2`) | Tier 3 (`impl-t3`) — see `MODELS.md`
- **Rigor Override:** *(optional — inherits `PROJECT.md` if omitted)*
- **Worktree:** `../wt-<task-id>` (`feat/<task-id>`)
- **Files in scope:** `<explicit file paths — disjoint from sibling wave tasks>`

## Goal
<1–2 sentences>

## Public Contract / Acceptance Criteria
- Contract commit: `contract: <task-id>` *(if applicable)*
- Invariants & edge cases to uphold: ...

## Non-Goals
- Do not modify files outside scope or add dependencies.

## Done Criteria
- Configured Done Gate in `PROJECT.md` exits 0 (e.g., `just cov`)
```
