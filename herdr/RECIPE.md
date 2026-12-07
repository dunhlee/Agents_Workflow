# Workflow Studio

Native Herdr GUI setup wizard for LLM-agnostic Orchestrator + Implementer multi-agent projects. Pick any installed agent CLI (`Claude Code`, `Antigravity`, `Gemini`, `Codex`, `OpenCode`, `Copilot`, `Pi`) as your Orchestrator (`lead`) and Implementer workers (`impl-t1..t3`), choose your tech stack and rigor profile, verify sign-ins, and launch an isolated project Space in one click.

![Workflow Studio](preview.png)

## Built from

- `mods/workflow-studio/mod.json`: registers the `Workflow Studio: New / Setup Project…` command palette entry (`mod.open`) and 720×650 dialog sizing.
- `mods/workflow-studio/main.js`: GPUI dialog & optional top-bar toggle button (`props.role === "toggle"`).
- `mods/workflow-studio/templates.js` & `protocols.js`: pure generators for Herdr templates (`lead.md`, `impl-t1..t3.md`) and repo protocol files (`ORCHESTRATOR.md`, `IMPLEMENTER.md`, `PROJECT.md`, `MODELS.md`, `AGENTS.md`, vendor `.md` entrypoints, and `justfile`).
- Access disclosure: runs local `sh` / `git` / agent CLIs via `exec` to verify sign-in status, writes Herdr templates to `herdr-core/templates`, and scaffolds workflow files into the folder you choose. Makes no background network requests on its own.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/workflow-studio` exits `0`.
- `Ctrl+Shift+P` (`Cmd+Shift+P`) lists **Workflow Studio: New / Setup Project…** and opens the wizard cleanly.
