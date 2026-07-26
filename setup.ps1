# finthesis-mvp automated setup (Windows / PowerShell)
# Run from the project root:  .\setup.ps1
# If PowerShell blocks it, run once:  Set-ExecutionPolicy -Scope CurrentUser RemoteSigned

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot

function Have($cmd) { return [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }

function Install-WithWinget($id, $friendly) {
    if (Have "winget") {
        Write-Host "==> Installing $friendly via winget..." -ForegroundColor Cyan
        winget install --id $id -e --source winget --accept-package-agreements --accept-source-agreements
        Write-Host "    $friendly installed. You may need to reopen the terminal so PATH updates." -ForegroundColor Yellow
    } else {
        Write-Host "!! $friendly is missing and winget is unavailable. Install it manually, then re-run." -ForegroundColor Red
        exit 1
    }
}

Write-Host "=== finthesis-mvp setup ===" -ForegroundColor Green

# ---- 1. System prerequisites ----
if (-not (Have "node")) { Install-WithWinget "OpenJS.NodeJS.LTS" "Node.js" }
if (-not (Have "git"))  { Install-WithWinget "Git.Git" "Git" }

# ---- 2. Install dependencies ----
Write-Host "==> Installing dependencies..." -ForegroundColor Cyan
Set-Location $root
npm install

# ---- 3. Environment ----
if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "    Created .env from template — EDIT IT and set your real DATABASE_URL." -ForegroundColor Yellow
} else {
    Write-Host "    .env already exists, leaving it untouched." -ForegroundColor DarkGray
}

# ---- Done ----
Write-Host ""
Write-Host "=== Setup complete! ===" -ForegroundColor Green
Write-Host "Next steps:" -ForegroundColor Green
Write-Host "  1. Edit .env and set your DATABASE_URL (Neon/Postgres connection string)."
Write-Host "  2. Start the app:  npm run dev"
