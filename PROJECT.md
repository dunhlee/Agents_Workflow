# PROJECT.md — Project & Architect Configuration

This file is the **single source of truth** for project-specific tooling, rigor level, guardrails, and Architect preferences. Both the Orchestrator (`ORCHESTRATOR.md`) and Implementer (`IMPLEMENTER.md`) read this file so protocol rules never drift out of sync.

> **Bootstrap & Evolution:** On a new repository—or whenever project phase, tech stack, or Architect preferences change—the Orchestrator proposes updates to this file and `justfile` and confirms with the Architect before dispatching tasks.

---

## Active Project Profile

- **Stack / Languages:** `Rust` *(e.g., Rust | TypeScript | Python | Go | Polyglot)*
- **Rigor Profile:** `Strict` *(choose `Strict` | `Standard` | `Rapid` — see definitions below)*
- **Base Branch:** `main`
- **Task Size Target:** `50–200 LOC` *(adjust for refactors, spikes, or docs)*
- **Isolation Strategy:** `git worktree` per parallel task (`just wt-new <task-id>`)
- **Dispatch Runner:** `Herdr` (`hc` CLI — templates `impl-t1`, `impl-t2`, `impl-t3` installed via `just herdr-setup`)

## Verification Gates (`justfile`)

| Gate | Command | Who Runs It | Purpose |
| :--- | :--- | :--- | :--- |
| **Fast Check** | `just check` | Implementer (inner loop) | Format check, strict lints (`0` warnings), fast unit/contract tests |
| **Guardrail Audit** | `just audit` | Implementer & Orchestrator | Mechanical check for contract-test tampering & forbidden escape hatches |
| **Done Gate** | `just cov` | Implementer (before commit) | `check` + `audit` + diff line coverage target (`100%` in `Strict`, `90%` in `Standard`) |
| **Strict Gate** | `just verify-strict` | Orchestrator (pre-handoff) | `cov` + diff-scoped mutation testing (`0` surviving mutants) |
| **Pre-Merge Sync** | `just wt-sync <id>` | Orchestrator (before merge) | Rebase task branch onto latest `main` + re-run `just check` |

## Stack Guardrails

- **Forbidden Escape Hatches (non-test code):**
  - *Rust (active):* `#[allow(...)`, `unsafe`, `.unwrap()`, `.expect(...)`, `panic!(...)`, `todo!()`, `dbg!(...)`, `// mutants:skip`
  - *TypeScript (reference):* `any`, `as unknown as`, `@ts-ignore`, `@ts-expect-error`, `eslint-disable`
  - *Python (reference):* `# type: ignore`, `# noqa`, `# pragma: no cover`, bare `except:`, `eval(`
- **Shared Wiring Files (Orchestrator updates on `main` before parallel waves):**
  - `Cargo.toml`, `Cargo.lock`, `src/lib.rs`, `src/main.rs` *(or stack equivalents like `package.json`, `src/index.ts`)*
- **Circuit Breaker Limits:**
  - **Stall Cap:** `3` consecutive gate runs failing on the *same* root error
  - **Session Ceiling:** `8` total gate runs per worker session

## Rigor Profile Reference

| Profile | Contract Commit? | Diff Coverage | Strict / Mutation Gate | Best For |
| :--- | :--- | :--- | :--- | :--- |
| **`Strict`** | Required (`contract: <id>`) | `100%` | Required (`just verify-strict`) | Core domain logic, production libraries, concurrency, security |
| **`Standard`** | Recommended for public APIs | `90–95%` | Optional (`just cov` suffices) | Standard product features, UI/API wiring, internal tools |
| **`Rapid`** | Skipped (use spec criteria) | Disabled / best-effort | Disabled (`just check` suffices) | Prototypes, spikes, throwaway experiments, docs |

## Architect Preferences

- **Approval Checkpoints:** Pause for Architect sign-off before spawning workers when introducing new modules, public APIs/traits, external dependencies, architectural shifts, or edits to `PROJECT.md` / `ORCHESTRATOR.md` / `IMPLEMENTER.md`.
- **Direct Orchestrator Edits:** Orchestrator may edit docs, `.tasks/*`, `justfile`, and shared module wiring stubs directly, but delegates production feature implementation to Implementer workers unless asked otherwise.

---

## State & Telemetry Layout (`.tasks/`)

- **`.tasks/<task-id>.md` (Tracked in branch):** Created inside the task's worktree as part of `contract: <task-id>` so isolated/sandboxed workers always have local read access.
- **`.tasks/STATUS.md` (Gitignored on `main`):** Local Orchestrator ledger avoiding cross-branch merge conflicts. Use this table format to track progress and continuous model telemetry:

```markdown
# Task Ledger & Telemetry

| Task ID | Wave | Branch | Model / Tier | Gate Runs | Escalated? | Surviving Mutants | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| auth-token | W1 | feat/auth-token | Tier 2 (Med) | 2 | No | 0 | Merged |
```
