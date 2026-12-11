@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  echo Buat virtual environment dan install requirements terlebih dahulu. Lihat README.md
  pause
  exit /b 1
)
.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
