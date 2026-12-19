# Agents_Workflow task map

Edit the Herdr mod sources. Use `just check` to load the mod for validation. The installer and `just gui` modify the local setup. Unit tests exercise release and stack logic offline.

From AgenticApps run `python -I context.py workflow`. Append a topic and `--show 1` for its first excerpt. In this checkout use `python -I ../context.py TOPIC`. Each reference pairs a local file with a symbol, heading or two source boundaries. Checks are suggestions and never run by the lookup.

## stack — Project markers and stack detection
Check `node --test tests/modules.test.mjs`

- `herdr/mods/workflow-studio/stack.js`
- `herdr/mods/workflow-studio/main.js#detectStack`
- `herdr/mods/workflow-studio/main.js#pickStack`

## setup — Tool checks and setup choices
Check `just check`

- `herdr/mods/workflow-studio/main.js#checkTools`
- `herdr/mods/workflow-studio/main.js#setupItems`
- `herdr/mods/workflow-studio/templates.js#gateTools`
- `herdr/mods/workflow-studio/templates.js#setupScript`

## agents — Agent selection, roles and accounts
Check `just check`

- `herdr/mods/workflow-studio/main.js#syncAgentsFromBins`
- `herdr/mods/workflow-studio/main.js#activeRoles`
- `herdr/mods/workflow-studio/main.js#verifyAccounts`

## shell — Herdr process adapter and PATH refresh
Check `just check`

- `herdr/mods/workflow-studio/shell.js#sysExec`
- `herdr/mods/workflow-studio/shell.js#freshPath`
- `herdr/mods/workflow-studio/shell.js#runSh`

## templates — Worker templates and project files
Check `just check`

- `herdr/mods/workflow-studio/templates.js#buildHerdrTemplates`
- `herdr/mods/workflow-studio/templates.js#buildProjectFiles`
- `herdr/mods/workflow-studio/templates.js#templateNames`

## protocols — Lead and implementer instructions
Check `just check`

- `herdr/mods/workflow-studio/protocols.js#buildOrchestratorMd`
- `herdr/mods/workflow-studio/protocols.js#buildImplementerMd`

## bootstrap — Destination, file handling and Git setup
Check `just check`

- `herdr/mods/workflow-studio/main.js#resolveTarget`
- `herdr/mods/workflow-studio/project-scripts.js`
- `herdr/mods/workflow-studio/main.js#bootstrapProject`

## updates — Release ordering and platform installers
Check `node --test tests/modules.test.mjs`

- `herdr/mods/workflow-studio/releases.js#latestReleaseTag`
- `herdr/mods/workflow-studio/releases.js#updateArgv`
- `herdr/mods/workflow-studio/main.js#checkForUpdates`

## drafts — Restore wizard state after setup
Check `just check`

- `herdr/mods/workflow-studio/main.js#restoreDraft`
- `herdr/mods/workflow-studio/main.js#saveDraft`
- `herdr/mods/workflow-studio/main.js#renderAgentPicker`

## wizard — UI controls, tool list and setup banners
Check `just check`

- `herdr/mods/workflow-studio/main.js#renderToolchain`
- `herdr/mods/workflow-studio/main.js#renderSetupBanner`
- `herdr/mods/workflow-studio/main.js#render`
