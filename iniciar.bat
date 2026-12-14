@echo off
chcp 65001 >nul
title YouTube Strategy Hub
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  No encontre Node.js en esta compu.
  echo  Instalalo desde https://nodejs.org  ^(version LTS^) y despues volve a abrir este archivo.
  echo.
  start "" "https://nodejs.org/"
  pause
  exit /b 1
)

if not exist ".env" (
  echo.
  echo  Primera vez: necesito tu clave de API de vidIQ.
  echo  La sacas en app.vidiq.com  -^>  Account Settings  -^>  MCP.
  echo  Se guarda solo en el archivo .env de esta carpeta ^(no se sube a GitHub^).
  echo.
  set /p VIDIQ_KEY= Pega tu clave y apreta Enter:
  call :guardar
)

findstr /b /c:"YT_API_KEY=" ".env" >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Aviso: tu .env no tiene YT_API_KEY ^(clave de YouTube Data API v3^).
  echo  Es opcional: con ella canales, videos, busquedas y tendencias salen gratis.
  echo  Como crearla: Ajustes -^> Conexion con YouTube, dentro del panel.
  echo.
)

start "" cmd /c "timeout /t 2 >nul & start http://localhost:3000"
node server\server.js
pause
exit /b 0

:guardar
> ".env" echo VIDIQ_API_KEY=%VIDIQ_KEY%
exit /b 0
