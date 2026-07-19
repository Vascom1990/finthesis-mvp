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
if (-not (Have "python") -and -not (Have "py")) { Install-WithWinget "Python.Python.3.12" "Python" }
if (-not (Have "node"))                          { Install-WithWinget "OpenJS.NodeJS.LTS" "Node.js" }
if (-not (Have "git"))                           { Install-WithWinget "Git.Git" "Git" }

# Resolve the python launcher
$py = if (Have "py") { "py" } elseif (Have "python") { "python" } else { $null }
if (-not $py) {
    Write-Host "!! Python still not on PATH. Reopen the terminal and re-run .\setup.ps1" -ForegroundColor Red
    exit 1
}

# ---- 2. Backend ----
Write-Host "==> Setting up backend..." -ForegroundColor Cyan
Set-Location (Join-Path $root "backend")

if (-not (Test-Path "venv")) {
    & $py -m venv venv
}
$venvPy = Join-Path (Get-Location) "venv\Scripts\python.exe"

& $venvPy -m pip install --upgrade pip
& $venvPy -m pip install -r requirements.txt

if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "    Created backend\.env from template — EDIT IT and set your real DATABASE_URL." -ForegroundColor Yellow
} else {
    Write-Host "    backend\.env already exists, leaving it untouched." -ForegroundColor DarkGray
}

# ---- 3. Frontend ----
Write-Host "==> Setting up frontend..." -ForegroundColor Cyan
Set-Location (Join-Path $root "frontend")
npm install

# ---- Done ----
Set-Location $root
Write-Host ""
Write-Host "=== Setup complete! ===" -ForegroundColor Green
Write-Host "Next steps:" -ForegroundColor Green
Write-Host "  1. Edit backend\.env and set your DATABASE_URL (Neon/Postgres connection string)."
Write-Host "  2. Start the backend:   cd backend; venv\Scripts\activate; uvicorn main:app --reload"
Write-Host "  3. Start the frontend:  cd frontend; npm run dev"
