# Packs the project on Windows for copying to the VPS, without node_modules, build output, local data or secrets.
# Usage (PowerShell, in the project folder):  powershell -ExecutionPolicy Bypass -File infrastructure\scripts\make-bundle.ps1
# Result: ..\nexzware-crm-<date>.tar.gz   Copy it with:  scp ..\nexzware-crm-<date>.tar.gz user@your-vps:/opt/
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$out = Join-Path (Split-Path $root -Parent) ("nexzware-crm-{0}.tar.gz" -f (Get-Date -Format 'yyyyMMdd-HHmm'))
Push-Location $root
try {
  tar.exe -czf $out --exclude=node_modules --exclude=.next --exclude=dist --exclude='*.tsbuildinfo' --exclude=storage `
    --exclude=.env --exclude=.env.production --exclude='.env.*.local' --exclude=test-results --exclude=playwright-report --exclude=.git .
  if ($LASTEXITCODE -ne 0) { throw "tar failed" }
  Write-Host "Created $out ($([math]::Round((Get-Item $out).Length / 1MB, 1)) MB)"
  Write-Host "Secrets (.env, .env.production) were left out on purpose. Create .env.production on the server."
} finally { Pop-Location }
