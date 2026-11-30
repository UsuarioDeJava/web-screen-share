; Instalador (electron-builder, oneClick): no lugar da janela padrão ("Instalando, por favor
; aguarde"), a janela da instalação com a cara da janela de início do app
; (native/install-splash.cs). Ela acompanha o instalador pelo PID e some quando ele termina.
; Se não abrir, fica a janela padrão. Com /S (instalação silenciosa de verdade), nada muda.
; Só no instalador (o desinstalador é montado com o mesmo arquivo).
!ifndef BUILD_UNINSTALLER

!macro customHeader
  Var wssSplash
!macroend

!macro customInit
  StrCpy $wssSplash "0"
  ${IfNot} ${Silent}
    ClearErrors
    SetOverwrite on
    File /oname=$TEMP\wss-install-splash.exe "${BUILD_RESOURCES_DIR}\..\native\bin\install-splash.exe"
    ${IfNot} ${Errors}
      System::Call 'kernel32::GetCurrentProcessId() i .r0'
      ; O progresso: o app é extraído em $PLUGINSDIR\7z-out (extractAppPackage.nsh) e tem
      ; ESTIMATED_SIZE KB.
      InitPluginsDir
      !ifdef ESTIMATED_SIZE
        Exec '"$TEMP\wss-install-splash.exe" "${VERSION}" $0 "$PLUGINSDIR\7z-out" ${ESTIMATED_SIZE}'
      !else
        Exec '"$TEMP\wss-install-splash.exe" "${VERSION}" $0'
      !endif
      ${IfNot} ${Errors}
        StrCpy $wssSplash "1"
        SetSilent silent
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

; Calado, o instalador só abre o app sozinho com --force-run (a atualização pelo app manda);
; instalando pelo Setup, abre aqui, como abria antes.
!macro customInstall
  ${If} $wssSplash == "1"
  ${AndIfNot} ${isForceRun}
    HideWindow
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
  ${EndIf}
!macroend
!endif
