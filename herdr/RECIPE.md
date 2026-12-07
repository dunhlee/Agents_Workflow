# Workflow Studio

Native Herdr GUI setup wizard for LLM-agnostic Orchestrator + Implementer multi-agent projects. Pick any installed agent CLI (`Claude Code`, `Antigravity`, `Gemini`, `Codex`, `OpenCode`, `Copilot`, `Pi`) as your Orchestrator (`lead`) and Implementer workers (`impl-t1..t3`), choose your tech stack and rigor profile, verify sign-ins, and launch an isolated project Space in one click.

![Workflow Studio](preview.png)

## Built from

- `mods/workflow-studio/mod.json`: registers the `Workflow Studio: New / Setup Project…` command palette entry (`mod.open`) and 720×650 dialog sizing.
- `mods/workflow-studio/main.js`: GPUI dialog & optional top-bar toggle button (`props.role === "toggle"`).
- Art: `mods/workflow-studio/logo.svg`, a full-color 64×64 tile (graphite `#2e3442`→`#171b23` gradient, amber lead node `#ffd98a`→`#f59e42` wired to three worker rings in teal `#5fd3c0`, blue `#6aa9f2` and violet `#a88bf0` for tiers 1–3), drawn with `image()` at 28px in the dialog header; `mods/workflow-studio/mark.svg`, the same glyph as a 16×16 single-color line icon, tinted `accent` via `svg()` at 14px in the top-bar toggle.
- `mods/workflow-studio/templates.js` & `protocols.js`: pure generators for Herdr templates (`lead.md`, `impl-t1..t3.md`) and repo protocol files (`ORCHESTRATOR.md`, `IMPLEMENTER.md`, `PROJECT.md`, `MODELS.md`, `AGENTS.md`, vendor `.md` entrypoints, and `justfile`).
- Header: the mod's version and an update control. **Check for updates** runs `git ls-remote --tags` against `github.com/dunhlee/Agents_Workflow` and compares the newest `vX.Y.Z` tag with the mod's `MOD_VERSION` (in `main.js`, kept equal to `package.json`). When a newer release exists it becomes **Update to vX.Y.Z →**, which opens a tab running that release's own installer (`install.ps1` via `powershell.exe -EncodedCommand`, or `install.sh` via `curl | sh`), pinned to the tag.
- Access disclosure. Nothing runs until you click. The mod contacts GitHub only on **Check for updates** / **Update**, and on your clicks it also:
  - runs local `sh`, `git` and agent CLIs via `exec`. **Verify Sign-In** runs `claude auth status` and `codex login status`, and for Antigravity/Gemini a one-line live prompt (`agy -p` / `gemini -p`) that uses a few tokens;
  - **Install CLI →** opens a tab running `npm install -g @openai/codex && codex login`;
  - when the wizard opens and whenever the folder changes, it checks which stack marker files (`Cargo.toml`, `go.mod`, `package.json`, `tsconfig.json`, `pyproject.toml`, `setup.py`, `setup.cfg`, `requirements.txt`, `Pipfile`) exist at the folder's root, reading none of them, and preselects that stack: exactly one stack's markers pick it, none or several pick **General** (the lead then sets up the gates). Picking a stack yourself overrides this until the folder changes. Rigor defaults to **Standard**;
  - when the wizard opens, and when the stack or rigor changes, it looks up the gate tools the generated `justfile` runs (`git`, `just` and its version, `hc`, plus the stack's tools such as `cargo-nextest` or `diff-cover`) with `command -v`, which runs nothing else. **Install N missing →** opens a tab that installs the missing ones that have a one-line install (`winget`/`brew`/`cargo install`/`npm install -g`/`pipx`); tools without one (Rust, Go, Node, `pytest`) get a hint instead;
  - **Launch** writes `lead.md` and `impl-t1..t3.md` into the global `herdr-core/templates` folder (a differing existing template is kept as `*.bak`) and, on Windows, appends Git for Windows' `bin` (for `sh.exe`) to your **User PATH**;
  - scaffolds workflow files into the folder you choose (existing files are kept unless *Overwrite* is on; then a differing file is first saved as `*.bak`), merges missing lines into `.gitignore`, and in a new repository runs `git init` and commits **only** the files it wrote.

## Watch out

- The `lead` / `impl-t*` templates are global to herdr-core, so the most recent launch decides which agents every project's `hc run impl-t2` starts. `MODELS.md` records each project's intended fleet.
- The target must be an absolute local path, not your home folder, a drive root, or a folder nested inside another Git repository.
- Generated `justfile`s need `just` >= 1.44 and a POSIX `sh` (Git for Windows' on Windows).

## Done when

- `herdr-app check ~/.config/herdr-app/mods/workflow-studio` exits `0`.
- `Ctrl+Shift+P` (`Cmd+Shift+P`) lists **Workflow Studio: New / Setup Project…** and opens the wizard cleanly.
