!include FileFunc.nsh

; NSIS CRC covers the PE stub, so the post-build version-resource edit would fail integrity check
CRCCheck off

!ifndef BUILD_UNINSTALLER

!macro customInstall
  IfFileExists "$INSTDIR\install-id.ini" install_id_exists
  ${GetTime} $0 "L" $1 $2 $3 $4 $5 $6 $7
  StrCpy $0 "$1$2$3$4$5$6$7"
  WriteINIStr "$INSTDIR\install-id.ini" "Setup" "installId" $0
  install_id_exists:
!macroend

!endif