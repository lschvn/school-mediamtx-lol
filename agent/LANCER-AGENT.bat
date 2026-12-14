@echo off
rem Double-clic : installe Node.js si besoin, puis lance l'agent (qui configure OBS lui-meme).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0lancer-agent.ps1"
pause
