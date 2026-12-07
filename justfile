# Workflow Studio development recipes. Projects get their own justfile from the wizard.
# On Windows, recipes run in Windows PowerShell so no POSIX sh is needed to install.

set windows-shell := ["powershell.exe", "-NoProfile", "-Command"]

# Install/update the Workflow Studio mod from this checkout and open it inside Herdr
[windows]
gui:
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "{{justfile_directory()}}/install.ps1"

# Install/update the Workflow Studio mod from this checkout and open it inside Herdr (macOS / Linux)
[unix]
gui:
    sh "{{justfile_directory()}}/install.sh"

# Validate the mod as Herdr loads it
check:
    herdr-app check "{{justfile_directory()}}/herdr/mods/workflow-studio"
