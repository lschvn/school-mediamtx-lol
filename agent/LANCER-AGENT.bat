@echo off
rem Double-clic : installe Node.js si besoin, demande le mot de passe OBS une fois, puis lance l'agent.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0lancer-agent.ps1"
pause
