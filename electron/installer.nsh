!macro customCheckAppRunning
  nsExec::ExecToLog 'taskkill /F /IM "fci-studio.exe" /T'
  nsExec::ExecToLog 'taskkill /F /IM "FCI Studio.exe" /T'
  nsExec::ExecToLog 'taskkill /F /IM "upscayl-bin.exe" /T'
  Sleep 1500
  nsExec::ExecToLog 'cmd.exe /C rd /S /Q "\\?\$INSTDIR\resources\standalone\.next\cache"'
  nsExec::ExecToLog 'cmd.exe /C rd /S /Q "\\?\$INSTDIR\resources\standalone\node_modules\.pnpm"'
!macroend

!macro customUnInstall
  nsExec::ExecToLog 'cmd.exe /C rd /S /Q "\\?\$INSTDIR\resources\standalone\.next\cache"'
  nsExec::ExecToLog 'cmd.exe /C rd /S /Q "\\?\$INSTDIR\resources\standalone\node_modules\.pnpm"'
!macroend
