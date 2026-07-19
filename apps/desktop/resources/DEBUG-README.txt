acpManager — Windows debugging
================================

If double-clicking acpManager.exe does nothing:

1. Run Start-Debug.bat (same folder as acpManager.exe)
2. A console window stays open and prints log tail on exit
3. Also open DevTools inside the app when it starts in debug mode

Log file locations (copy any that exist):
  %TEMP%\acpManager-debug.log
  %USERPROFILE%\acpManager-debug.log
  %APPDATA%\acpManager\logs\main.log

Command line:
  acpManager.exe --debug

What to send back:
  - Full content of the log files
  - Exit code printed by Start-Debug.bat
  - Windows version (Win10/11) and whether SmartScreen blocked the app
