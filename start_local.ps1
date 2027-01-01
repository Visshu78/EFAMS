$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Write-Host "Starting PARAKH Backend (Port 8000, Private Embedded AI Engine) and Frontend (Port 5173)..." -ForegroundColor Green

Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root\backend'; .\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000"

Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root\frontend'; npm run dev -- --host 127.0.0.1 --port 5173"

Write-Host "Portal URL:    http://127.0.0.1:5173" -ForegroundColor Yellow
Write-Host "Backend API:   http://127.0.0.1:8000" -ForegroundColor Yellow
