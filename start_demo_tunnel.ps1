# =========================================================================
# EFAMS Live Demo Tunnel (Option 1 - Local RTX 4050 GPU + Dummy Data)
# Serves Frontend + Backend on a single port (8000) and opens a temporary
# HTTPS Cloudflare Quick Tunnel URL you can share for live demos.
# Close this window after the demo to immediately shut down the public link.
# =========================================================================

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "`n[1/3] Building production React frontend..." -ForegroundColor Cyan
Push-Location "$Root\frontend"
npm run build
if ($LASTEXITCODE -ne 0) { throw "Frontend build failed." }
Pop-Location

Write-Host "`n[2/3] Checking cloudflared..." -ForegroundColor Cyan
$cf = Get-Command cloudflared -ErrorAction SilentlyContinue
if (-not $cf) {
    Write-Host "cloudflared is not installed yet." -ForegroundColor Yellow
    Write-Host "Install it once with:  winget install Cloudflare.cloudflared" -ForegroundColor Green
    Write-Host "Then close & reopen PowerShell and re-run .\start_demo_tunnel.ps1" -ForegroundColor Yellow
    exit 1
}

Write-Host "`n[3/3] Starting EFAMS Fast AI Engine (8081) + Backend/Frontend (8000)..." -ForegroundColor Cyan
$llamaJob = $null
$llamaExe = "$Root\backend\llama_bin\llama-server.exe"
$ggufModel = "$Root\backend\models_gguf\gemma-3-4b-it-Q4_K_M.gguf"
$mmproj = "$Root\backend\models_gguf\mmproj-F16.gguf"
if ((Test-Path $llamaExe) -and (Test-Path $ggufModel) -and (Test-Path $mmproj)) {
    $llamaJob = Start-Process -FilePath $llamaExe `
        -ArgumentList "-m", $ggufModel, "--mmproj", $mmproj, "--host", "127.0.0.1", "--port", "8081", "-ngl", "99", "-c", "4096", "--flash-attn", "on" `
        -WorkingDirectory "$Root\backend" `
        -PassThru
}

$backendJob = Start-Process -FilePath "$Root\backend\.venv\Scripts\python.exe" `
    -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000" `
    -WorkingDirectory "$Root\backend" `
    -PassThru

Start-Sleep -Seconds 4
Write-Host "`nOpening temporary Cloudflare HTTPS tunnel (Ctrl+C to stop)..." -ForegroundColor Green
Write-Host "Share the https://*.trycloudflare.com link shown below:`n" -ForegroundColor Yellow

try {
    & cloudflared tunnel --url http://127.0.0.1:8000
} finally {
    if ($backendJob -and -not $backendJob.HasExited) {
        Stop-Process -Id $backendJob.Id -Force
    }
    if ($llamaJob -and -not $llamaJob.HasExited) {
        Stop-Process -Id $llamaJob.Id -Force
    }
    Write-Host "`nEFAMS local server and AI engine stopped." -ForegroundColor Cyan
}
