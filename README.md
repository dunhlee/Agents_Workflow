# Herdr Workflow Studio (LLM-Agnostic Multi-Agent Setup)

A native [Herdr](https://herdr.dev) GUI wizard (`mods/workflow-studio`) and deterministic `justfile` + Git worktree workflow that works with **any** coding agent CLIs installed on your machine:
- **Claude-Only**, **Gemini / Antigravity-Only**, **Codex-Only**, or **any hybrid mix** (`Claude Code`, `Antigravity (agy)`, `Gemini CLI`, `OpenAI Codex`, `OpenCode`, `Copilot`, `Pi`).
- Dynamically generates role-matched `.md` files (`ORCHESTRATOR.md`, `IMPLEMENTER.md`, `PROJECT.md`, `MODELS.md`, `AGENTS.md`, plus `CLAUDE.md` / `GEMINI.md` / `.codex/config.toml` only for the agents you actually chose).

---

## Before you start

All you need is **[Herdr](https://herdr.dev)** (`herdr-app` and `hc`). Install it with `irm https://herdr.dev/install.ps1 | iex` (Windows) or `curl -fsSL https://herdr.dev/install.sh | sh` (macOS / Linux).

The wizard checks for everything else and installs it with one click, **Install everything →** at the top of the window:

- **Git.** On Windows this is [Git for Windows](https://git-scm.com/downloads), installed with `winget`; the wizard and the project's `justfile` run under the `sh.exe` it ships, and the wizard puts that on your PATH. Install it first: until it's there, the wizard can't check sign-ins or set up a project.
- **A coding agent CLI.** Claude Code, Antigravity and Codex are installed with the vendor's own installer (no Node.js needed), then signed in. Any other CLI Herdr knows about (Gemini CLI, OpenCode, Copilot, Pi) works once it's installed. Each agent you pick gets a **Sign in →** button if it isn't signed in.
- **The gate tools:** [`just`](https://just.systems) 1.44 or newer, and the build tools your project's stack needs (for example `cargo-nextest` for Rust or `pnpm` for TypeScript).

The installs run in a tab of their own, where you can follow them and answer any prompt. When they finish, press Enter and the wizard comes back with your choices, finds the new tools and checks your sign-ins. You don't need to restart Herdr. On macOS and Linux, Herdr's terminals keep the PATH they had when Herdr's core started; if a new tool landed outside it, the wizard says so and offers **Refresh Herdr's PATH →**.

## Install in 1 Command

**Windows (standard, non-Administrator PowerShell):**
```powershell
irm https://raw.githubusercontent.com/dunhlee/Agents_Workflow/main/install.ps1 | iex
```

**macOS / Linux:**
```sh
curl -fsSL https://raw.githubusercontent.com/dunhlee/Agents_Workflow/main/install.sh | sh
```

**Or with `npx`**, if you already have [Node.js](https://nodejs.org) 18 or newer (the two commands above don't need it):
```sh
npx github:dunhlee/Agents_Workflow
```

Each one installs the Workflow Studio mod into Herdr, starts Herdr if it isn't running, and opens the wizard. The repository also carries the `herdr-mod` topic for Herdr's mod gallery at [herdr.dev/mods](https://herdr.dev/mods).

---

## Your First Five Minutes

1. **Pick a folder.** An existing project, or a new folder for a new one. The wizard picks the tech stack from the files it finds there (`Cargo.toml`, `package.json`, `pyproject.toml`, `go.mod`, ...), or **General** for an empty folder.
2. **Pick your agents.** One Orchestrator (`lead`) that plans and reviews, and the Implementers that write the code: one agent for all three tiers, or **Customize per tier…**. If anything is missing, click **Install everything →** at the top: one tab installs Git first, then the gate tools and the agents you picked, then signs you in, and brings the wizard back. **Verify Sign-In** checks an agent you already had.
3. **Click Launch Project in Herdr.** The wizard:
   - writes the workflow files into the folder: `ORCHESTRATOR.md`, `IMPLEMENTER.md`, `PROJECT.md`, `MODELS.md`, `AGENTS.md`, a `justfile` with the quality gates, and `CLAUDE.md` / `GEMINI.md` / `.codex/config.toml` only for the agents you chose. Files already there are kept unless you turn on **Overwrite**;
   - writes this project's Herdr templates (`<project>-lead`, `<project>-impl-t1..t3`; `MODELS.md` lists them);
   - in a new folder, runs `git init` and commits only the files it wrote;
   - opens a Herdr space named after the folder, with the Orchestrator running in a `lead` tab.
4. **Talk to the lead.** It reads the protocol, looks at your repo, and suggests changes to `PROJECT.md` and the `justfile` (your real build and test commands). In an existing repo it asks to commit the workflow files first, because worktrees only see committed files. Then tell it what to build.
5. **Watch the work happen.** The lead splits your goal into small tasks, gives each its own Git worktree (`../wt-<task>`, branch `feat/<task>`), and starts an Implementer for it with `hc run`. Workers appear as Herdr terminals. When one finishes, the lead rebases it, runs the gates (`just check`, `just cov`, `just verify-strict`, depending on rigor) and reviews the diff, then brings you a summary. **You approve each merge**, and you answer any permission prompt a worker shows in its own tab; the lead never answers those for you.

Useful while it runs: `hc ls` (live workers), `hc read <name>` (a worker's screen), `hc templates` (this project's templates).

---

## Opening Workflow Studio Anytime

Once installed, open the GUI inside Herdr via:
- **`Ctrl+Shift+P`** (`Cmd+Shift+P` on macOS) → **`Workflow Studio: New / Setup Project…`**
- Clicking the **`workflow`** button in the top bar (if added to your layout)
- Re-running any install command above (or `just gui` from a local clone)

## Updating

Herdr never updates mods you added. Click **Check for updates** in the wizard's header: when a newer release exists it becomes **Update to vX.Y.Z →**, which runs that release's installer in a new tab. Re-running any install command above works too. Projects you already set up keep their files: open the wizard on the project, turn on **Overwrite** and click Launch to regenerate them (changed files are kept as `*.bak`).
