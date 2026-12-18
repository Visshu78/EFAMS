$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Write-Host "Starting EFAMS Fast AI Engine (Port 8081), Backend (Port 8000), and Frontend (Port 5173)..." -ForegroundColor Green

$llamaExe = "$Root\backend\llama_bin\llama-server.exe"
$ggufModel = "$Root\backend\models_gguf\gemma-3-4b-it-Q4_K_M.gguf"
$mmproj = "$Root\backend\models_gguf\mmproj-F16.gguf"

if ((Test-Path $llamaExe) -and (Test-Path $ggufModel) -and (Test-Path $mmproj)) {
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root\backend'; .\llama_bin\llama-server.exe -m models_gguf\gemma-3-4b-it-Q4_K_M.gguf --mmproj models_gguf\mmproj-F16.gguf --host 127.0.0.1 --port 8081 -ngl 99 -c 4096 --flash-attn on"
} else {
    Write-Host "Note: llama-server or GGUF weights not found - backend will use PyTorch fallback." -ForegroundColor Yellow
}

Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root\backend'; .\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000"

Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root\frontend'; npm run dev -- --host 127.0.0.1 --port 5173"

Write-Host "Portal URL:    http://127.0.0.1:5173" -ForegroundColor Yellow
Write-Host "API Docs:      http://127.0.0.1:8000/docs" -ForegroundColor Yellow
Write-Host "Fast AI Engine: http://127.0.0.1:8081" -ForegroundColor Cyan
