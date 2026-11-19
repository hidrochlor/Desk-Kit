@echo off
rem Started by Studio (Settings > Claude), hidden. Output goes to helper.log.
rem %1 = full path of node.exe (npm.cmd sits next to it).
cd /d "%~dp0"
if not exist node_modules call "%~dp1npm.cmd" install --omit=dev >> helper.log 2>&1
"%~1" server.js >> helper.log 2>&1
