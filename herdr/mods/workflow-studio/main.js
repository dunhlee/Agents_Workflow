// Workflow Studio: native Herdr GUI wizard for choosing your Orchestrator + Implementer agents
// directly from the coding agent CLIs installed on your machine.
import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import {
  exec, home, checking, spaces, knownAgents, pickFolder, run,
  openOverlay, closeOverlay, notify, theme, settings, window as appWindow, props as blockProps,
} from "herdr";
import {
  STACKS, RIGORS, workerTierHint, commandForAgent, leadArgvForAgent,
  buildHerdrTemplates, buildProjectFiles,
} from "./templates.js";
import { STATUS_LEDGER_MD } from "./protocols.js";

const BOOT_PROMPT = "Read ORCHESTRATOR.md, PROJECT.md, and MODELS.md, and run 'hc --skill' once. Inspect this repo, confirm if PROJECT.md or justfile need any adjustments, and let me know you are ready as Orchestrator.";

// Cross-platform POSIX shell locator (native sh on macOS/Linux; Git for Windows bin/sh.exe on Windows).
let cachedSh = null;
async function runSh(script, args = []) {
  const tryExec = (bin) => exec(bin, ["-c", script, "wf", ...args]);
  if (cachedSh) return tryExec(cachedSh);
  try {
    const r = await tryExec("sh");
    cachedSh = "sh";
    return r;
  } catch (err) {
    const git = await exec("git", ["--exec-path"]).catch(() => null);
    const out = (git && git.code === 0) ? git.stdout.trim().replace(/\\/g, "/") : "";
    const m = /^([A-Za-z]:\/.*)\/[^/]+\/libexec\/git-core\/?$/.exec(out);
    if (!m) throw err;
    cachedSh = `${m[1]}/bin/sh.exe`;
    return tryExec(cachedSh);
  }
}

const stop = (_e, cx) => cx.stop_propagation();

function S() {
  const b = Number(settings().ui_font_size) || 13;
  return { title: b + 2, section: b - 1, body: b, small: b - 1 };
}

function primaryBtn(id, label, t, enabled, onClick) {
  return h_flex().id(id).h(32).px(16).gap(6).flex_none().items_center().rounded(7)
    .bg(enabled ? t.solid : t.raised).border_1().border_color(enabled ? t.solid : t.border)
    .text_size(S().body).font_semibold().text_color(enabled ? t.solid_foreground : t.muted)
    .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).active((s) => s.opacity(0.72)).on_mouse_down("left", stop).on_click(onClick))
    .child(label);
}

function secondaryBtn(id, label, t, onClick, small = false) {
  return h_flex().id(id).h(small ? 24 : 30).px(small ? 9 : 12).gap(6).flex_none().items_center().rounded(6)
    .border_1().border_color(t.border).bg(t.chrome)
    .text_size(small ? S().small : S().body).text_color(t.foreground)
    .cursor_pointer().hover((s) => s.bg(t.hover)).active((s) => s.bg(t.selected))
    .on_mouse_down("left", stop).on_click(onClick).child(label);
}

export default class WorkflowStudio extends View {
  init(_props, cx) {
    this.role = (blockProps() && blockProps().role) ? blockProps().role : "dialog";
    if (this.role === "toggle") return;

    this.handle = cx.focus_handle();
    const h = home().replace(/\\/g, "/");
    const active = spaces().find((s) => s.active);
    const initialDir = (active && active.folder && active.folder.replace(/\\/g, "/") !== h)
      ? active.folder
      : `${h}/Desktop/MyProject`;

    this.folderInput = InputState.new({ placeholder: "Select or enter a project directory…" });
    this.folderInput.set_value(initialDir);
    this.folderInput.on("change", (_e, cx) => {
      this.folder = this.folderInput.value();
      this.error = null;
      cx.notify();
    });
    this.folder = initialDir;

    this.installedAgents = [];
    this.selectableAgents = [];
    this.programMap = {};
    this.leadAgent = "claude";
    this.workerAgent = "claude";
    this.splitTiers = false;
    this.tierAgents = { t1: "claude", t2: "claude", t3: "claude" };

    this.stack = "rust";
    this.rigor = "Strict";
    this.overwrite = false;
    this.authState = {}; // { [key]: "checking" | "ok" | "needs_login" }
    this.busy = false;
    this.busyText = "";
    this.error = null;

    if (checking()) return;

    this.handle.focus();
    this.detectAgents(cx);
  }

  detectAgents(cx) {
    cx.spawn(async (cx) => {
      try {
        const list = (await knownAgents()) || [];
        const map = {};
        for (const a of list) map[a.key] = a;
        this.programMap = map;

        // Show all installed agents PLUS primary supported engines (claude, antigravity/gemini, codex)
        // so users can also see and configure Codex even before installing its binary.
        const featured = ["claude", "antigravity", "codex"];
        const installed = list.filter((a) => a.installed);
        const shown = [...installed];
        for (const fk of featured) {
          if (!shown.some((x) => x.key === fk)) {
            const known = map[fk];
            if (known) shown.push(known);
            else shown.push({ key: fk, name: fk === "codex" ? "Codex" : fk, icon: `icons/${fk}.svg`, tint: false, installed: false, run: fk === "codex" ? ["codex", "--no-daemon"] : [fk] });
          }
        }
        this.selectableAgents = shown;
        this.installedAgents = installed;

        const keys = installed.map((a) => a.key);
        if (keys.length > 0) {
          const prefLead = keys.includes("antigravity") ? "antigravity"
            : (keys.includes("gemini") ? "gemini" : keys[0]);
          const prefWorker = keys.includes("claude") ? "claude" : keys[0];
          this.leadAgent = prefLead;
          this.workerAgent = prefWorker;
          this.tierAgents = { t1: prefWorker, t2: prefWorker, t3: prefWorker };
        }
        cx.notify();
      } catch {
        // Keep safe defaults
      }
    });
  }

  activeRoles() {
    if (this.splitTiers) {
      return {
        lead: this.leadAgent,
        t1: this.tierAgents.t1,
        t2: this.tierAgents.t2,
        t3: this.tierAgents.t3,
      };
    }
    return {
      lead: this.leadAgent,
      t1: this.workerAgent,
      t2: this.workerAgent,
      t3: this.workerAgent,
    };
  }

  isWindows() {
    const plat = appWindow() ? appWindow().platform : null;
    if (plat) return plat === "windows";
    return /^[A-Za-z]:[\\/]/.test(home());
  }

  close() {
    const id = blockProps() ? blockProps().overlay : null;
    if (id) closeOverlay(id);
    else run("overlay.close", {});
  }

  browseFolder(cx) {
    cx.spawn(async (cx) => {
      const picked = await pickFolder({ prompt: "Select Project Folder" }).catch(() => null);
      if (picked) {
        this.folder = picked;
        this.folderInput.set_value(picked);
        this.error = null;
        cx.notify();
      }
    });
  }

  verifyAccounts(cx) {
    const roles = this.activeRoles();
    const unique = [...new Set([roles.lead, roles.t1, roles.t2, roles.t3])];
    for (const k of unique) this.authState[k] = "checking";
    cx.notify();

    cx.spawn(async (cx) => {
      await Promise.all(unique.map(async (k) => {
        try {
          if (k === "claude") {
            const r = await runSh("claude auth status --json 2>/dev/null");
            const ok = r.code === 0 && !/"loggedIn"\s*:\s*false/.test(r.stdout);
            this.authState[k] = ok ? "ok" : "needs_login";
          } else if (k === "codex") {
            const hasBin = await runSh("command -v codex >/dev/null 2>&1");
            if (hasBin.code !== 0) {
              this.authState[k] = "not_installed";
            } else {
              const r = await runSh("codex login status >/dev/null 2>&1");
              this.authState[k] = r.code === 0 ? "ok" : "needs_login";
            }
          } else if (k === "antigravity" || k === "agy") {
            const r = await runSh('agy -p "Reply OK" >/dev/null 2>&1');
            this.authState[k] = r.code === 0 ? "ok" : "needs_login";
          } else if (k === "gemini") {
            const r = await runSh('gemini -p "Reply OK" >/dev/null 2>&1');
            this.authState[k] = r.code === 0 ? "ok" : "needs_login";
          } else {
            const prog = this.programMap[k];
            const bin = (prog && prog.run && prog.run[0]) ? prog.run[0] : k;
            const r = await runSh('command -v "$1" >/dev/null 2>&1', [bin]);
            this.authState[k] = r.code === 0 ? "ok" : "not_installed";
          }
        } catch {
          this.authState[k] = "needs_login";
        }
        cx.notify();
      }));
    });
  }

  openSignInTab(agentKey) {
    const prog = this.programMap[agentKey];
    let argv;
    if (agentKey === "claude") argv = ["claude", "auth", "login"];
    else if (agentKey === "codex") argv = ["codex", "login"];
    else argv = leadArgvForAgent(agentKey, prog ? prog.run : null);
    run("tab.new", { name: `login-${agentKey}`, argv });
    this.close();
  }

  openInstallTab(agentKey) {
    if (agentKey === "codex") {
      run("tab.new", { name: "install-codex", task: "npm install -g @openai/codex && codex login" });
      this.close();
    }
  }

  bootstrapProject(cx) {
    const target = String(this.folder || "").trim();
    if (!target || this.busy) {
      if (!target) { this.error = "Choose a target project folder first."; cx.notify(); }
      return;
    }

    this.busy = true;
    this.busyText = "Configuring Herdr templates & project files…";
    this.error = null;
    cx.notify();

    const isWin = this.isWindows();
    const roles = this.activeRoles();
    const herdrTpls = buildHerdrTemplates(roles, this.programMap);
    const { files: allProjectFiles, obsoleteFiles } = buildProjectFiles({
      stack: this.stack,
      rigor: this.rigor,
      roles,
      programMap: this.programMap,
      isWindows: isWin,
    });
    const overwrite = this.overwrite;

    cx.spawn(async (cx) => {
      try {
        // 1. On Windows, ensure Git's bin/ (POSIX sh.exe) is on User PATH so Herdr templates work
        if (isWin) {
          await exec("powershell.exe", [
            "-NoProfile", "-Command",
            "$gitCmd = (Get-Command git -ErrorAction SilentlyContinue).Source; if ($gitCmd) { $gitBin = Join-Path (Split-Path (Split-Path $gitCmd -Parent) -Parent) 'bin'; if (Test-Path (Join-Path $gitBin 'sh.exe')) { $up = [Environment]::GetEnvironmentVariable('Path','User'); if ($up -notlike \"*$gitBin*\") { [Environment]::SetEnvironmentVariable('Path', \"$up;$gitBin\", 'User') } } }",
          ]).catch(() => null);
        }

        // 2. Write BOM-free Herdr Core templates + config.toml
        const h = home().replace(/\\/g, "/");
        const coreDir = isWin ? `${h}/AppData/Roaming/herdr-core` : `${h}/.config/herdr-core`;
        const tplDir = `${coreDir}/templates`;
        for (const [name, content] of Object.entries(herdrTpls)) {
          const r = await runSh('mkdir -p "$1" && printf "%s" "$3" > "$1/$2"', [tplDir, name, content]);
          if (r.code !== 0) throw new Error(r.stderr || `Failed writing template ${name}`);
        }
        await runSh('mkdir -p "$1" && { [ -f "$1/config.toml" ] || printf "%s\\n" "draft_wait = 5" "restore_screen = true" > "$1/config.toml"; }', [coreDir]);

        // 3. Write project workflow files into target folder
        const normTarget = target.replace(/\\/g, "/").replace(/\/+$/, "");
        for (const [relPath, content] of Object.entries(allProjectFiles)) {
          const fullPath = `${normTarget}/${relPath}`;
          const script = overwrite
            ? 'mkdir -p "$(dirname "$1")" && printf "%s" "$2" > "$1"'
            : 'mkdir -p "$(dirname "$1")" && { [ -f "$1" ] || printf "%s" "$2" > "$1"; }';
          const r = await runSh(script, [fullPath, content]);
          if (r.code !== 0) throw new Error(r.stderr || `Failed writing ${relPath}`);
        }
        if (overwrite && obsoleteFiles.length > 0) {
          for (const rel of obsoleteFiles) {
            await runSh('rm -f "$1"', [`${normTarget}/${rel}`]).catch(() => null);
          }
        }

        await runSh('mkdir -p "$1/.tasks" && { [ -f "$1/.tasks/STATUS.md" ] || printf "%s" "$2" > "$1/.tasks/STATUS.md"; }', [normTarget, STATUS_LEDGER_MD]);

        // 4. Initialize Git baseline on main so `git worktree add` works immediately
        this.busyText = "Initializing Git baseline…";
        cx.notify();
        const gitInit = await runSh(
          'cd "$1" && { [ -d .git ] || git init -b main; } && { git rev-parse --verify HEAD >/dev/null 2>&1 || { git add . && git commit -m "chore: bootstrap multi-agent workflow"; }; }',
          [normTarget]
        );
        if (gitInit.code !== 0) throw new Error(gitInit.stderr || "Git baseline initialization failed");

        // 5. Open or focus Space in Herdr with the chosen `lead` Orchestrator!
        const leaf = normTarget.split("/").filter(Boolean).pop() || "project";
        const spaceName = leaf.toLowerCase().replace(/[^a-z0-9_-]/g, "-");
        const existing = spaces().find((sp) => sp.folder.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() === normTarget.toLowerCase() || sp.name.toLowerCase() === spaceName);
        const leadProg = this.programMap[roles.lead];
        const leadArgv = leadArgvForAgent(roles.lead, leadProg ? leadProg.run : null);

        if (existing) {
          run("space.select", { id: existing.id });
          run("tab.new", { space: existing.id, name: "lead", folder: target, argv: leadArgv, task: BOOT_PROMPT });
        } else {
          run("space.new", { name: spaceName, folder: target, tab: "lead", argv: leadArgv, task: BOOT_PROMPT });
        }

        const leadName = (leadProg && leadProg.name) ? leadProg.name : roles.lead;
        const workerProg = this.programMap[roles.t2];
        const workerName = (workerProg && workerProg.name) ? workerProg.name : roles.t2;
        notify({
          title: `Space '${spaceName}' launched`,
          body: `Lead: ${leadName} · Workers: ${workerName} · ${this.stack.toUpperCase()} (${this.rigor})`,
          level: "success",
        });
        this.busy = false;
        this.close();
      } catch (e) {
        this.busy = false;
        this.error = String((e && e.message) ? e.message : e);
        cx.notify();
      }
    });
  }

  renderToggle() {
    const t = theme();
    return h_flex().size_full().pl(10).items_center().bg(t.chrome)
      .child(h_flex().id("open-workflow-studio").h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(t.chrome).text_color(t.muted).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).active((s) => s.bg(t.selected))
        .on_mouse_down("left", stop)
        .on_click(() => openOverlay({ mod: "workflow-studio", kind: "dialog", width: 720, height: 650 }))
        .child(svg("mods/workflow-studio/mark.svg").size(14).flex_none().text_color(t.accent))
        .child("workflow"));
  }

  renderAgentIcon(t, prog, size = 15) {
    if (!prog || !prog.icon) return svg("icons/agent.svg").size(size).flex_none().text_color(t.muted);
    return prog.tint
      ? svg(prog.icon).size(size).flex_none().text_color(t.foreground)
      : image(prog.icon).w(size).h(size).flex_none();
  }

  // Renders clickable cards for installed agents + featured engines (Claude, Antigravity, Codex)
  renderAgentPicker(t, idPrefix, selectedKey, onPick) {
    const s = S();
    const list = this.selectableAgents.length > 0
      ? this.selectableAgents
      : [
          { key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: false, installed: true },
          { key: "antigravity", name: "Antigravity", icon: "icons/antigravity.svg", tint: false, installed: true },
          { key: "codex", name: "Codex", icon: "icons/codex.svg", tint: false, installed: false },
        ];

    return h_flex().gap(6).flex_wrap().children(list.map((prog) => {
      const on = selectedKey === prog.key;
      const missing = prog.installed === false;
      return h_flex().id(`${idPrefix}-${prog.key}`).h(34).px(11).gap(7).items_center().rounded(7).cursor_pointer()
        .border_1().border_color(on ? t.accent : t.border).bg(on ? t.selected : t.chrome)
        .hover((st) => st.bg(on ? t.selected : t.hover)).on_mouse_down("left", stop)
        .on_click((_e, cx) => onPick(prog.key, cx))
        .child(this.renderAgentIcon(t, prog, 15))
        .child(div().text_size(s.body).when(on, (el) => el.font_semibold()).text_color(missing && !on ? t.muted : t.foreground).child(prog.name))
        .when(missing, (el) => el.child(div().text_size(s.small - 1).text_color(t.muted).child("(not installed)")));
    }));
  }

  agentStatusChip(t, key) {
    const prog = this.programMap[key];
    const isInstalled = prog ? prog.installed !== false : true;
    const auth = this.authState[key];
    const missing = auth === "not_installed" || (!auth && !isInstalled);
    const dotColor = missing ? t.ansi1 : (auth === "ok" ? t.ansi2 : (auth === "needs_login" ? t.blocked : t.ansi2));
    const statusText = missing ? "not installed"
      : (auth === "checking" ? "verifying…" : (auth === "ok" ? "verified" : (auth === "needs_login" ? "sign-in required" : "installed")));

    return h_flex().id(`acct-${key}`).h(32).px(10).gap(7).items_center().rounded(6).border_1().border_color(t.border).bg(t.chrome)
      .child(div().w(7).h(7).rounded_full().bg(dotColor))
      .child(this.renderAgentIcon(t, prog, 14))
      .child(div().font_semibold().text_size(S().small).child((prog && prog.name) ? prog.name : key))
      .child(div().text_size(S().small).text_color(missing ? t.ansi1 : (auth === "needs_login" ? t.blocked : t.muted)).child(`· ${statusText}`))
      .when(auth === "needs_login", (el) => el.child(secondaryBtn(`login-${key}`, "Sign in →", t, () => this.openSignInTab(key), true)))
      .when(missing && key === "codex", (el) => el.child(secondaryBtn("install-codex", "Install CLI →", t, () => this.openInstallTab("codex"), true)));
  }

  cycleTierAgent(tierKey, cx) {
    const src = this.selectableAgents.length > 0 ? this.selectableAgents : [{ key: "claude" }, { key: "codex" }];
    const keys = src.map((a) => a.key);
    const cur = this.tierAgents[tierKey] || keys[0];
    const idx = keys.indexOf(cur);
    this.tierAgents[tierKey] = keys[(idx + 1) % keys.length];
    cx.notify();
  }

  render(cx) {
    if (this.role === "toggle") return this.renderToggle();

    const t = theme();
    const s = S();
    const roles = this.activeRoles();
    const uniqueAgents = [...new Set([roles.lead, roles.t1, roles.t2, roles.t3])];
    const activeSp = spaces().find((sp) => sp.active);
    const section = (label) => div().text_size(s.section).font_semibold().text_color(t.muted).child(label);

    return v_flex().id("workflow-studio-root").track_focus(this.handle).size_full().min_h(0).bg(t.popover).text_color(t.foreground).text_size(s.body)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { this.close(); cx.stop_propagation(); }
      })
      // Header
      .child(h_flex().h(52).px(18).gap(10).flex_none().items_center().border_b(1).border_color(t.border)
        .child(svg("mods/workflow-studio/mark.svg").size(18).flex_none().text_color(t.accent))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().text_size(s.title).font_semibold().child("Workflow Studio"))
          .child(div().text_size(s.small).text_color(t.muted).child(
            `Choose your Orchestrator & Workers from ${this.installedAgents.length || "installed"} detected agent CLI(s)`
          )))
        .child(h_flex().h(20).px(6).items_center().rounded(4).border_1().border_color(t.border).text_size(s.small - 1).text_color(t.muted).child("Esc"))
        .child(secondaryBtn("close-top", "Close", t, () => this.close(), true)))

      // Body
      .child(div().id("wf-body").flex_1().min_h(0).overflow_y_scrollbar()
        .child(v_flex().p(18).gap(15)
          // 1. Project Folder
          .child(v_flex().gap(6)
            .child(h_flex().justify_between().items_center()
              .child(section("1 · PROJECT DIRECTORY"))
              .children([activeSp && activeSp.folder ? secondaryBtn("use-active", `Use current space (${activeSp.name})`, t, (_e, cx) => {
                this.folder = activeSp.folder;
                this.folderInput.set_value(activeSp.folder);
                cx.notify();
              }, true) : null].filter(Boolean)))
            .child(h_flex().gap(8).items_center()
              .child(h_flex().flex_1().min_w(0).h(32).px(10).items_center().rounded(6).border_1().border_color(t.input).bg(t.background)
                .child(Input.new(this.folderInput).flex_1().min_w(0).h_full().text_size(s.body).text_color(t.foreground)))
              .child(secondaryBtn("browse-folder", "Browse…", t, (_e, cx) => this.browseFolder(cx)))))

          // 2. Who Orchestrates (Lead)?
          .child(v_flex().gap(6)
            .child(h_flex().justify_between().items_center()
              .child(section("2 · ORCHESTRATOR AGENT (LEAD — PLANS, CONTRACTS & REVIEW)"))
              .child(div().text_size(s.small).text_color(t.muted).child(`Command: ${commandForAgent(roles.lead, "lead", this.programMap[roles.lead]?.run)}`)))
            .child(this.renderAgentPicker(t, "pick-lead", this.leadAgent, (key, cx) => {
              this.leadAgent = key;
              cx.notify();
            })))

          // 3. Who Implements (Workers)?
          .child(v_flex().gap(6)
            .child(h_flex().justify_between().items_center()
              .child(section("3 · IMPLEMENTER WORKERS (ISOLATED GIT WORKTREES)"))
              .child(secondaryBtn("split-tiers", this.splitTiers ? "Use single worker agent" : "Customize per tier…", t, (_e, cx) => {
                this.splitTiers = !this.splitTiers;
                if (!this.splitTiers) {
                  this.tierAgents = { t1: this.workerAgent, t2: this.workerAgent, t3: this.workerAgent };
                }
                cx.notify();
              }, true)))
            .when(!this.splitTiers, (el) => el
              .child(this.renderAgentPicker(t, "pick-worker", this.workerAgent, (key, cx) => {
                this.workerAgent = key;
                this.tierAgents = { t1: key, t2: key, t3: key };
                cx.notify();
              }))
              .child(div().text_size(s.small).text_color(t.muted).child(workerTierHint(this.workerAgent))))
            .when(this.splitTiers, (el) => el
              .child(h_flex().p(10).gap(8).flex_wrap().items_center().rounded(7).border_1().border_color(t.border).bg(t.background)
                .children([
                  ["t1", "Tier 1 · Low (Mechanical)"],
                  ["t2", "Tier 2 · Med (Standard)"],
                  ["t3", "Tier 3 · High (Escalation)"],
                ].map(([tk, label]) => {
                  const k = this.tierAgents[tk];
                  const prog = this.programMap[k];
                  return h_flex().id(`tier-${tk}`).h(30).px(10).gap(6).items_center().rounded(6).cursor_pointer()
                    .border_1().border_color(t.accent).bg(t.chrome).hover((st) => st.bg(t.hover))
                    .on_mouse_down("left", stop).on_click((_e, cx) => this.cycleTierAgent(tk, cx))
                    .child(div().text_size(s.small).text_color(t.muted).child(`${label}:`))
                    .child(this.renderAgentIcon(t, prog, 13))
                    .child(div().font_semibold().text_size(s.small).child((prog && prog.name) ? prog.name : k));
                })))))

          // 4. Stack & Rigor
          .child(h_flex().gap(14).items_start()
            .child(v_flex().flex_1().gap(6)
              .child(section("4 · TECH STACK"))
              .child(h_flex().gap(5).flex_wrap().children(STACKS.map(([k, label]) => {
                const on = this.stack === k;
                return h_flex().id(`stack-${k}`).h(28).px(10).items_center().rounded(6).cursor_pointer()
                  .border_1().border_color(on ? t.accent : t.border).bg(on ? t.selected : t.chrome)
                  .text_size(s.small).when(on, (el) => el.font_semibold())
                  .hover((st) => st.bg(on ? t.selected : t.hover)).on_mouse_down("left", stop)
                  .on_click((_e, cx) => { this.stack = k; cx.notify(); }).child(label);
              }))))
            .child(v_flex().flex_1().gap(6)
              .child(section("5 · RIGOR PROFILE"))
              .child(h_flex().gap(5).flex_wrap().children(RIGORS.map(([k, label]) => {
                const on = this.rigor === k;
                return h_flex().id(`rigor-${k}`).h(28).px(10).items_center().rounded(6).cursor_pointer()
                  .border_1().border_color(on ? t.accent : t.border).bg(on ? t.selected : t.chrome)
                  .text_size(s.small).when(on, (el) => el.font_semibold())
                  .hover((st) => st.bg(on ? t.selected : t.hover)).on_mouse_down("left", stop)
                  .on_click((_e, cx) => { this.rigor = k; cx.notify(); }).child(label);
              })))))

          // 5. Account Verification
          .child(v_flex().gap(6)
            .child(h_flex().justify_between().items_center()
              .child(section("6 · SELECTED ACCOUNTS"))
              .child(secondaryBtn("verify-btn", "Verify Sign-In", t, (_e, cx) => this.verifyAccounts(cx), true)))
            .child(h_flex().gap(8).flex_wrap().children(uniqueAgents.map((k) => this.agentStatusChip(t, k)))))

          // Overwrite checkbox
          .child(h_flex().id("overwrite-row").gap(8).items_center().cursor_pointer()
            .on_mouse_down("left", stop).on_click((_e, cx) => { this.overwrite = !this.overwrite; cx.notify(); })
            .child(div().size(16).flex_none().rounded(4).border_1().border_color(this.overwrite ? t.solid : t.input).bg(this.overwrite ? t.solid : t.background)
              .flex().items_center().justify_center().text_size(11).text_color(t.solid_foreground).child(this.overwrite ? "✓" : ""))
            .child(div().text_size(s.small).text_color(t.muted).child("Overwrite existing workflow files if target folder already has them")))

          .children([this.error ? div().p(10).rounded(6).border_1().border_color(t.ansi1).bg(t.background).text_size(s.small).text_color(t.ansi1).child(this.error) : null].filter(Boolean))))

      // Footer
      .child(h_flex().h(52).px(18).gap(10).flex_none().items_center().border_t(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().text_size(s.small).text_color(this.busy ? t.working : t.muted)
          .child(this.busy ? this.busyText : "Open anytime via top-bar 'workflow' button or Ctrl+Shift+P → Workflow Studio"))
        .child(secondaryBtn("cancel-btn", "Cancel", t, () => this.close()))
        .child(primaryBtn("create-btn", this.busy ? "Launching…" : "Launch Project in Herdr", t, !this.busy, (_e, cx) => this.bootstrapProject(cx))));
  }
}
