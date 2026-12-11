@echo off
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" -m chp.verify --data data\plant
) else (
  py -3 -m chp.verify --data data\plant
)
pause
