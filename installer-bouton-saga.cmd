@echo off
title Installation du bouton SAGA
echo.
echo   Installation du bouton "Fiche critere - Circulaire"
echo   Patientez quelques secondes, ne fermez pas cette fenetre...
echo.
set "FICHIER=%TEMP%\bouton-saga.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { [Net.ServicePointManager]::SecurityProtocol = 'Tls12'; $w = New-Object Net.WebClient; $w.Proxy.Credentials = [Net.CredentialCache]::DefaultNetworkCredentials; $w.DownloadFile('https://ruizbf96-hash.github.io/gbs-fiches/bouton-saga.ps1', $env:FICHIER) } catch { Write-Host $_.Exception.Message; exit 1 }"
if errorlevel 1 goto echec
powershell -NoProfile -STA -ExecutionPolicy Bypass -File "%FICHIER%"
if errorlevel 1 goto echec
exit /b 0

:echec
echo.
echo   L'installation n'a pas abouti.
echo   Faites une capture d'ecran de cette fenetre et envoyez-la.
echo.
pause
exit /b 1
