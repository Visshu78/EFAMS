Write-Host "Starting EFAMS Backend (Port 8000) and Frontend (Port 5173)..." -ForegroundColor Green

Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location 'd:\ArmyIntership\Feedback_system\backend'; .\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000"

Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location 'd:\ArmyIntership\Feedback_system\frontend'; npm run dev -- --host 127.0.0.1 --port 5173"

Write-Host "Portal URL: http://127.0.0.1:5173" -ForegroundColor Yellow
Write-Host "API Docs:   http://127.0.0.1:8000/docs" -ForegroundColor Yellow
