@echo off
rem Downloads the rules library (made by GitHub after every push) into this project. Close Godot first.
cd /d "%~dp0"
curl -L --fail -o library.zip https://github.com/trongtinvd/TPWTCH/releases/download/library/tpwtch-library.zip
if errorlevel 1 (echo Could not download it. Has the GitHub action "Godot library" finished? & pause & exit /b 1)
tar -xf library.zip
del library.zip
echo Done.
pause
