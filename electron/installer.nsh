!macro customCheckAppRunning
  nsExec::ExecToLog 'taskkill /F /IM "fci-studio.exe" /T'
  nsExec::ExecToLog 'taskkill /F /IM "FCI Studio.exe" /T'
  nsExec::ExecToLog 'taskkill /F /IM "upscayl-bin.exe" /T'
  Sleep 1500
!macroend
