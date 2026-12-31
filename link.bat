@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist bin\cloudflared.exe (echo Нет файла bin\cloudflared.exe & pause & exit /b)
curl -s -o nul http://127.0.0.1:4300/ || start "Сайт" /min cmd /c start.bat
echo Сейчас появится адрес вида https://...trycloudflare.com
echo Отправьте его сотрудникам. Пока это окно открыто, ссылка работает.
echo.
bin\cloudflared.exe tunnel --no-autoupdate --url http://127.0.0.1:4300 2>&1 | findstr /i "trycloudflare.com ERR"
pause
