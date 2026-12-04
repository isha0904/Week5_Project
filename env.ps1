# One-line setup for a PowerShell window (run it with the leading dot so the settings stay):
#     . .\env.ps1
# Adds the per-user .NET SDK and Podman to PATH and points W5_PACKAGE at the course package.
# If W5_PACKAGE is already set (for example to another location), it is left unchanged.

$env:PATH = "$env:USERPROFILE\.dotnet;$env:LOCALAPPDATA\Programs\Podman;$env:PATH"
$env:DOTNET_ROOT = "$env:USERPROFILE\.dotnet"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'

if (-not $env:W5_PACKAGE) {
    $env:W5_PACKAGE = Join-Path $env:USERPROFILE `
        'BP\Early Careers Software Engineering (SWE) Programme-2026 - SWE programme - Documents\Week 5\Assests\integrated-release'
}

$ok = { param($label, $good) if ($good) { "  ok    $label" } else { "  MISSING $label" } }
& $ok "W5_PACKAGE = $env:W5_PACKAGE" (Test-Path (Join-Path $env:W5_PACKAGE 'run.py'))
& $ok 'dotnet (.NET SDK)' ([bool](Get-Command dotnet -ErrorAction SilentlyContinue))
& $ok 'podman' ([bool](Get-Command podman -ErrorAction SilentlyContinue))
& $ok 'python' ([bool](Get-Command python -ErrorAction SilentlyContinue))
"Next: python project\tools\hanoi.py telemetry --workspace .tmp\my-telemetry-1"
"  or: python `"`$env:W5_PACKAGE\run.py`" serve --source project --workspace .tmp\play --hint-mode success"
