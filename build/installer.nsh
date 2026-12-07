; Windows installer hook (electron-builder picks up build/installer.nsh automatically).
; Replaces the stock _CHECK_APP_RUNNING (allowOnlyOneInstallerInstance.nsh) with two changes:
;   1. kill with /t so child processes (node / claude) holding files die too, 3 rounds
;   2. when it still survives (elevated old copy / antivirus), show concrete Chinese steps
;      instead of the generic "cannot be closed, close it manually".

!include "getProcessInfo.nsh"
Var qnSelfPid

!macro _QN_FIND_APP _ERR
  nsExec::Exec `"$SYSDIR\cmd.exe" /c tasklist /FI "USERNAME eq %USERNAME%" /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO csv | "$SYSDIR\find.exe" "${APP_EXECUTABLE_FILENAME}"`
  Pop ${_ERR}
!macroend

!macro _QN_KILL_APP _FORCE
  nsExec::Exec `"$SYSDIR\cmd.exe" /c taskkill ${_FORCE} /t /im "${APP_EXECUTABLE_FILENAME}" /fi "PID ne $qnSelfPid" /fi "USERNAME eq %USERNAME%"`
  Pop $R2
!macroend

!macro customCheckAppRunning
  ${GetProcessInfo} 0 $qnSelfPid $1 $2 $3 $4
  ${if} $3 != "${APP_EXECUTABLE_FILENAME}"
    !insertmacro _QN_FIND_APP $R0
    ${if} $R0 == 0
      ${ifNot} ${isUpdated}
        MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK qnStop
        Quit
      ${endIf}
      qnStop:
      DetailPrint `Closing running "${PRODUCT_NAME}"...`
      ; polite first, so the app can flush its databases
      !insertmacro _QN_KILL_APP ""
      Sleep 1500

      qnRetry:
      StrCpy $R1 0
      ${do}
        !insertmacro _QN_FIND_APP $R0
        ${if} $R0 != 0
          ${exitDo}
        ${endIf}
        IntOp $R1 $R1 + 1
        ${if} $R1 > 3
          ${exitDo}
        ${endIf}
        DetailPrint `Waiting for "${PRODUCT_NAME}" to close ($R1/3)...`
        !insertmacro _QN_KILL_APP "/f"
        Sleep 2000
      ${loop}

      ${if} $R0 == 0
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "全能管家 还在运行，安装程序关不掉它。$\r$\n$\r$\n请这样做：$\r$\n1. 按 Ctrl+Shift+Esc 打开任务管理器，切到「详细信息」页；$\r$\n2. 在每一个 全能管家.exe 上点右键 →「结束进程树」；$\r$\n3. 回到这里点「重试」。$\r$\n$\r$\n如果提示「拒绝访问」(旧版以管理员身份运行或被杀毒软件保护)：$\r$\n点「取消」→ 重启电脑 → 不要打开全能管家，直接再运行本安装包即可，不用先卸载。" /SD IDCANCEL IDRETRY qnRetry
        Quit
      ${endIf}
    ${endIf}
  ${endIf}
!macroend
