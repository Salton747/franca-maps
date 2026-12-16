@echo off
cd /d "%~dp0"
where py >nul 2>&1
if errorlevel 1 (
 echo Instale Python 3 ou use uma hospedagem de site estatico.
 pause
 exit /b 1
)
start "" http://127.0.0.1:8080/
py -m http.server 8080 --bind 127.0.0.1
