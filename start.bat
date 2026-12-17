@echo off
chcp 65001 > nul
start http://127.0.0.1:5000
C:\venv_meteo\Scripts\python.exe app.py
pause
    