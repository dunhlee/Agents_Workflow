# Workflow Studio

Native Herdr GUI setup wizard for LLM-agnostic Orchestrator + Implementer multi-agent projects. Pick any installed agent CLI (`Claude Code`, `Antigravity`, `Gemini`, `Codex`, `OpenCode`, `Copilot`, `Pi`) as your Orchestrator (`lead`) and Implementer workers (`impl-t1..t3`), choose your tech stack and rigor profile, verify sign-ins, and launch an isolated project Space in one click.

![Workflow Studio](preview.png)

## Built from

- `mods/workflow-studio/mod.json`: registers the `Workflow Studio: New / Setup Project…` command palette entry (`mod.open`) and 720×650 dialog sizing.
- `mods/workflow-studio/main.js`: GPUI dialog & optional top-bar toggle button (`props.role === "toggle"`).
- Art: `mods/workflow-studio/logo.svg`, a full-color 64×64 tile (graphite `#2e3442`→`#171b23` gradient, amber lead node `#ffd98a`→`#f59e42` wired to three worker rings in teal `#5fd3c0`, blue `#6aa9f2` and violet `#a88bf0` for tiers 1–3), drawn with `image()` at 28px in the dialog header; `mods/workflow-studio/mark.svg`, the same glyph as a 16×16 single-color line icon, tinted `accent` via `svg()` at 14px in the top-bar toggle.
- `mods/workflow-studio/templates.js` & `protocols.js`: pure generators for each project's Herdr templates (`<project>-lead.md`, `<project>-impl-t1..t3.md`) and repo protocol files (`ORCHESTRATOR.md`, `IMPLEMENTER.md`, `PROJECT.md`, `MODELS.md`, `AGENTS.md`, vendor `.md` entrypoints, and `justfile`).
- Header: the mod's version and an update control. **Check for updates** runs `git ls-remote --tags` against `github.com/dunhlee/Agents_Workflow` and compares the newest `vX.Y.Z` tag with the mod's `MOD_VERSION` (in `main.js`, kept equal to `package.json`). When a newer release exists it becomes **Update to vX.Y.Z →**, which opens a tab running that release's own installer (`install.ps1` via `powershell.exe -EncodedCommand`, or `install.sh` via `curl | sh`), pinned to the tag.
- Access disclosure. Nothing runs until you click. The mod contacts GitHub only on **Check for updates** / **Update**, and on your clicks it also:
  - runs local `sh`, `git` and agent CLIs via `hc exec` / `exec`. **Verify Sign-In** runs `claude auth status`, `codex login status`, and `agy usage --json` (zero tokens; falls back to `agy -p` only on older builds without `usage`), and for Gemini CLI a one-line live prompt (`gemini -p`) that uses a few tokens;
  - **Install everything →** (the banner at the top, shown while something is missing; Git first on Windows), **Install & sign in →** and **Sign in →** open one setup tab that installs the missing gate tools, then the chosen agents with the vendor's own installer (`claude.ai/install`, `antigravity.google/cli/install`, `chatgpt.com/codex/install`, `.ps1` on Windows, `.sh` elsewhere), then signs in (`claude auth login`, `codex login`, and `agy` last because it starts the agent). Before opening it the wizard saves its choices with `setShared("workflow-studio.draft")` (kept two hours, cleared on Launch); the tab ends by reopening the wizard (`herdr-app do mod.open`), which restores them, checks the PATH again and runs **Verify Sign-In**. **Verify Sign-In** first checks each of these is on PATH;
  - checks run through `hc exec`, so they see what Herdr's terminals see: on Windows herdr-core gives every program the current user and system PATH, so nothing needs a restart. On macOS/Linux/WSL they also put the login shell's current PATH (and `~/.local/bin`, `~/.cargo/bin`, Homebrew) in front, and when a tool is found there but not on herdr-core's PATH the wizard offers **Refresh Herdr's PATH →**, which runs `hc server restart --fresh` from a shell outside Herdr's terminals so new terminals see the updated PATH while running terminals stay alive;
  - when the wizard opens and whenever the folder changes, it checks which stack marker files (`Cargo.toml`, `go.mod`, `package.json`, `tsconfig.json`, `pyproject.toml`, `setup.py`, `setup.cfg`, `requirements.txt`, `Pipfile`) exist at the folder's root, reading none of them, and preselects that stack: exactly one stack's markers pick it, none or several pick **General** (the lead then sets up the gates). Picking a stack yourself overrides this until the folder changes. Rigor defaults to **Standard**;
  - when the wizard opens, and when the stack or rigor changes, it looks up the gate tools the generated `justfile` runs (`git`, `just` and its version, `hc`, plus the stack's tools such as `cargo-nextest` or `diff-cover`) with `command -v` (on Windows without Git, which has no `sh` yet, with `where.exe`), which runs nothing else. **Install N missing →** opens a tab that installs the missing ones that have a one-line install (`winget`/`brew`/`apt-get`/`cargo install`/`npm install -g`/`pipx`; Git comes first); tools without one (Rust, Go, Node, `pytest`) get a hint instead;
  - **Launch** writes the project's own `<project>-lead.md` and `<project>-impl-t1..t3.md` into `herdr-core/templates` (a differing existing template is kept as `*.bak`; the shared `lead` / `impl-t*` templates from before v0.1.7 are left alone) and, on Windows, appends Git for Windows' `bin` (for `sh.exe`) to your **User PATH**;
  - scaffolds workflow files into the folder you choose (existing files are kept unless *Overwrite* is on; then a differing file is first saved as `*.bak`), merges missing lines into `.gitignore`, and in a new repository runs `git init` and commits **only** the files it wrote.

## Watch out

- Herdr keeps templates in one folder for every project, so each project's get names of their own: `<project>` is the folder's name plus a short hash of its path (e.g. `myapp-k3f9-impl-t2`), so folders with the same name don't collide and relaunching a folder rewrites its own. `MODELS.md` lists them. They stay in `herdr-core/templates` after a project is deleted; remove them there if you like.
- Projects set up before v0.1.7 dispatch to the shared `impl-t*` templates, which the last pre-v0.1.7 launch decided. Open the wizard on such a project, turn on **Overwrite** and Launch to move it to its own (the wizard warns when one hasn't been).
- The target must be an absolute local path, not your home folder, a drive root, or a folder nested inside another Git repository.
- Generated `justfile`s need `just` >= 1.44 and a POSIX `sh` (Git for Windows' on Windows).
- herdr-core keeps its environment across a plain `hc server restart` and app restarts. On macOS/Linux/WSL, **Refresh Herdr's PATH →** runs `hc server restart --fresh` with the login shell's current PATH so new terminals adopt it without ending running programs.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/workflow-studio` exits `0`.
- `Ctrl+Shift+P` (`Cmd+Shift+P`) lists **Workflow Studio: New / Setup Project…** and opens the wizard cleanly.
