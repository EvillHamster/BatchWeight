@echo off
setlocal
chcp 65001 >nul
title BatchWeight
cd /d "%~dp0"
node scripts/start-local.mjs
if errorlevel 1 pause
