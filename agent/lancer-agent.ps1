# Lanceur de l'agent LoL Watch pour un PC de stream (Windows).
# 1. Installe Node.js LTS avec winget s'il manque ou s'il est trop ancien (>= 23.6 requis).
# 2. OBS est configuré et lancé par l'agent lui-même (serveur WebSocket, mode Simple).
# 3. Lance l'agent et le relance tout seul s'il s'arrête.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$Host.UI.RawUI.WindowTitle = "LoL Watch - agent ($env:COMPUTERNAME)"

function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

# First Node.js >= 23.6 found: every "node" in PATH (nvm or an old install may come first),
# then the default install folder of the LTS package.
function Find-Node {
  $candidates = @(Get-Command node -All -ErrorAction SilentlyContinue | ForEach-Object { $_.Source })
  $candidates += Join-Path $env:ProgramFiles 'nodejs\node.exe'
  foreach ($c in $candidates) {
    if (-not (Test-Path $c)) { continue }
    try {
      $v = [version]((& $c --version).TrimStart('v'))
      if ($v -ge [version]'23.6.0') { return $c }
    } catch {}
  }
  return $null
}

if (-not (Test-Path .env)) {
  Write-Host "Fichier agent\.env introuvable. Demande-le a l'admin et enregistre-le dans ce dossier sous le nom .env (pas .env.txt)." -ForegroundColor Red
  Write-Host "Dossier : $PSScriptRoot" -ForegroundColor Red
  exit 1
}

$node = Find-Node
if (-not $node) {
  Write-Host 'Installation de Node.js (une seule fois)...' -ForegroundColor Yellow
  winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements --silent
  Refresh-Path
  $node = Find-Node
  if (-not $node) {
    Write-Host 'Node.js >= 23.6 est introuvable. Installe la version LTS depuis https://nodejs.org puis relance.' -ForegroundColor Red
    exit 1
  }
}

Write-Host ''
Write-Host "Agent '$env:COMPUTERNAME' : laisse cette fenetre ouverte, avec le client LoL connecte. OBS est ouvert par l'agent." -ForegroundColor Green
Write-Host 'Ctrl+C pour arreter.' -ForegroundColor Green
Write-Host ''
while ($true) {
  & $node --env-file=.env src/agent.ts
  Write-Host "L'agent s'est arrete (code $LASTEXITCODE). Relance dans 10 s... (Ctrl+C pour quitter)" -ForegroundColor Yellow
  Start-Sleep -Seconds 10
}
