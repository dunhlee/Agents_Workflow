# Herdr Workflow Studio (LLM-Agnostic Multi-Agent Setup)

A native [Herdr](https://herdr.dev) GUI wizard (`mods/workflow-studio`) and deterministic `justfile` + Git worktree workflow that works with **any** coding agent CLIs installed on your machine:
- **Claude-Only**, **Gemini / Antigravity-Only**, **Codex-Only**, or **any hybrid mix** (`Claude Code`, `Antigravity (agy)`, `Gemini CLI`, `OpenAI Codex`, `OpenCode`, `Copilot`, `Pi`).
- Dynamically generates role-matched `.md` files (`ORCHESTRATOR.md`, `IMPLEMENTER.md`, `PROJECT.md`, `MODELS.md`, `AGENTS.md`, plus `CLAUDE.md` / `GEMINI.md` / `.codex/config.toml` only for the agents you actually chose).

---

## Install in 1 Command

Prerequisite: [Herdr](https://herdr.dev) installed (`herdr-app` + `hc`) and `git`.

### Option 1: `npx` (Windows, macOS & Linux)
```sh
npx github:dunhlee/Agents_Workflow
```

### Option 2: `curl` (macOS / Linux) & `irm` (Windows PowerShell)

**macOS / Linux:**
```sh
curl -fsSL https://raw.githubusercontent.com/dunhlee/Agents_Workflow/main/install.sh | sh
```

**Windows (standard non-Admin PowerShell):**
```powershell
irm https://raw.githubusercontent.com/dunhlee/Agents_Workflow/main/install.ps1 | iex
```

### Option 3: Herdr Mods Gallery (`herdr.dev/mods`)
Add the GitHub topic **`herdr-mod`** to the repository—Herdr indexes `herdr/RECIPE.md` and `herdr/mods/workflow-studio/` automatically on `herdr.dev/mods`.

---

## Opening Workflow Studio Anytime

Once installed, open the GUI inside Herdr via:
- **`Ctrl+Shift+P`** (`Cmd+Shift+P` on macOS) → **`Workflow Studio: New / Setup Project…`**
- Clicking the **`workflow`** button in the top bar (if added to your layout)
- Running `npx github:dunhlee/Agents_Workflow` (or `just gui` from a local clone)

## Updating

Herdr never updates mods you added. Click **Check for updates** in the wizard's header: when a newer release exists it becomes **Update to vX.Y.Z →**, which runs that release's installer in a new tab. Re-running any install command above works too. Projects you already set up keep their files: open the wizard on the project, turn on **Overwrite** and click Launch to regenerate them (changed files are kept as `*.bak`).
