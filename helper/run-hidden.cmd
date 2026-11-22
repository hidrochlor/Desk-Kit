@echo off
rem Started by Studio (Settings > Claude), hidden. Output goes to helper.log.
rem %1 = full path of node.exe (npm.cmd sits next to it).
rem %2 = the site's wp-content folder (from WordPress). Empty = server.js walks up from its own folder.
cd /d "%~dp0"
if not "%~2"=="" set "DESK_CWD=%~2"
if not exist node_modules call "%~dp1npm.cmd" install --omit=dev >> helper.log 2>&1
"%~1" server.js >> helper.log 2>&1
