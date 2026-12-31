# Packs the committed project on Windows for copying to the VPS.
# Usage (PowerShell, in the project folder):  powershell -ExecutionPolicy Bypass -File infrastructure\scripts\make-bundle.ps1
# Result: ..\nexzware-crm-<date>-<commit>.tar.gz   Copy it with:  scp ..\nexzware-crm-<...>.tar.gz user@your-vps:/opt/
#
# Only files committed to Git are packed (git archive). That keeps out node_modules, build output, .env files,
# database backups, uploads and test output, and keeps Linux line endings in shell scripts.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
Push-Location $root
try {
  git rev-parse --verify HEAD 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "This folder has no Git commit yet. Commit the code first (see docs/16-HOSTINGER-BEGINNER-GUIDE.md)." }
  $dirty = git status --porcelain
  if ($dirty) { Write-Warning "There are uncommitted changes. They are NOT in the bundle. Commit them first if they should be deployed." }
  $commit = (git rev-parse --short HEAD).Trim()
  $out = Join-Path (Split-Path $root -Parent) ("nexzware-crm-{0}-{1}.tar.gz" -f (Get-Date -Format 'yyyyMMdd-HHmm'), $commit)
  git -c core.autocrlf=false archive --format=tar.gz -o $out HEAD
  if ($LASTEXITCODE -ne 0) { throw "git archive failed" }
  Write-Host "Created $out ($([math]::Round((Get-Item $out).Length / 1MB, 1)) MB) from commit $commit"
  Write-Host "Secrets (.env, .env.production) and backups are never in the bundle. Create .env.production on the server."
} finally { Pop-Location }
