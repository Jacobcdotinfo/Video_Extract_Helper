@echo off
setlocal
set "ISCC=%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe"
if not exist "%ISCC%" (
    echo Install Inno Setup 6 first: https://jrsoftware.org/isdl.php
    pause
    exit /b 1
)
"%ISCC%" "%~dp0VideoExtractHelper.iss"
if errorlevel 1 (
    pause
    exit /b 1
)
echo Installer built in dist.
pause
