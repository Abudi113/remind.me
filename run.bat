@echo off
cd remind.me
start cmd /k "npm start"
timeout /t 2 /nobreak >nul
start http://localhost:3001/index.html
