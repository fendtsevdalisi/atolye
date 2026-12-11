@echo off
rem Atolye'yi baslatir: yerel sunucuyu kucuk pencerede acar, tarayicida sayfayi acar.
cd /d "%~dp0"
start "Atolye sunucu" /min cmd /c "npx vite --port 5180"
timeout /t 3 /nobreak >nul
start "" "http://localhost:5180/"
