# Mo Surge Deploy Studio (giao dien web) — thu muc CODE\DEPLOY
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$DeployStudio = if ($env:SURGE_STUDIO_DIR) { $env:SURGE_STUDIO_DIR } else { Join-Path (Split-Path -Parent $Root) "DEPLOY" }
$Port = if ($env:DEPLOY_UI_PORT) { $env:DEPLOY_UI_PORT } else { 3456 }

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "Can cai Node.js" -ForegroundColor Red
  pause
  exit 1
}

if (-not (Test-Path (Join-Path $DeployStudio "server.js"))) {
  Write-Host "Khong tim thay DEPLOY tai: $DeployStudio" -ForegroundColor Red
  pause
  exit 1
}

# Tranh giu server.js cu (thieu API GitHub Pages / Netlify moi)
Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }

$url = "http://127.0.0.1:$Port/"
Write-Host "Studio: $DeployStudio | WEB: $Root | port $Port" -ForegroundColor DarkGray
Write-Host "Mo trinh duyet: $url" -ForegroundColor Cyan
Start-Process $url

$env:DEPLOY_UI_PORT = $Port
$env:PORT = $Port
$env:WEB_PROJECT_ROOT = $Root

Push-Location $DeployStudio
try {
  node server.js
} finally {
  Pop-Location
}