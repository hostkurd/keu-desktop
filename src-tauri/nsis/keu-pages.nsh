; KEU setup and uninstaller pages (see keu-ui.nsh for the window and side panel).
; Included by installer.nsi after the language strings.

; ---------------------------------------------------------------------------
; Setup: is KEU already on this computer? Called at the end of .onInit.
Function KeuDetect
  StrCpy $KeuInstalled 0
  StrCpy $KeuFlow "install"
  StrCpy $KeuDesktop 1
  ${If} $NoShortcutMode = 1
    StrCpy $KeuDesktop 0
  ${EndIf}
  ReadRegStr $0 SHCTX "${UNINSTKEY}" "UninstallString"
  ${If} $0 == ""
    Return
  ${EndIf}
  StrCpy $KeuInstalled 1
  StrCpy $KeuDesktop 0 ; repair and update keep the shortcuts as they are
  ReadRegStr $ExistingVersion SHCTX "${UNINSTKEY}" "DisplayVersion"
  nsis_tauri_utils::SemverCompare "${VERSION}" $ExistingVersion
  Pop $VersionCompareResult
  ${If} $VersionCompareResult = 0
    StrCpy $KeuFlow "repair"
  ${ElseIf} $VersionCompareResult = -1
    StrCpy $KeuFlow "newer"
  ${Else}
    StrCpy $KeuFlow "update"
  ${EndIf}
FunctionEnd

; ---------------------------------------------------------------------------
; 1. Welcome (new installs only)
Function KeuPageWelcome
  ${If} $PassiveMode = 1
  ${OrIf} $KeuInstalled = 1
    Abort
  ${EndIf}
  StrCpy $0 1
  Call KeuSteps
  Call KeuNewPage
  !insertmacro KeuLabel ${KEU_M} 34 ${KEU_TW} 40 "$(keuWelcomeTitle)" $KeuFTitle ${KEU_TITLE}
  !insertmacro KeuLabel ${KEU_M} 78 ${KEU_TW} 26 "$(keuWelcomeSub)" $KeuFSub ${KEU_ACCENT}
  !insertmacro KeuLabel ${KEU_M} 116 ${KEU_TW} 92 "$(keuWelcomeText)" $KeuFBody ${KEU_TEXT}
  !insertmacro KeuLabel ${KEU_M} 214 ${KEU_TW} 66 "$(keuWelcomeText2)" $KeuFBody ${KEU_TEXT}

  ; Small language list at the bottom
  !insertmacro KeuLabel ${KEU_M} 378 70 24 "$(keuLanguage)" $KeuFSmall ${KEU_MUTED}
  !insertmacro KeuRect 110 374 120 120
  ${NSD_CreateDropList} $R6 $R7 $R8 $R9 ""
  Pop $KeuLangList
  SendMessage $KeuLangList ${WM_SETFONT} $KeuFSmall 1
  ${NSD_CB_AddString} $KeuLangList "کوردی"
  ${NSD_CB_AddString} $KeuLangList "English"
  ${If} $LANGUAGE = ${LANG_ENGLISH}
    ${NSD_CB_SelectString} $KeuLangList "English"
  ${Else}
    ${NSD_CB_SelectString} $KeuLangList "کوردی"
  ${EndIf}
  ${NSD_OnChange} $KeuLangList KeuLangChange

  !insertmacro KeuButtons ${SW_HIDE} "$(keuNextBtn)" ${SW_SHOW}
  nsDialogs::Show
FunctionEnd

; Choosing the other language starts the setup again in that language
; (so Kurdish is laid out right to left)
Function KeuLangChange
  Pop $0
  ${NSD_GetText} $KeuLangList $1
  StrCpy $2 ${LANG_SORANI}
  ${If} $1 == "English"
    StrCpy $2 ${LANG_ENGLISH}
  ${EndIf}
  ${If} $2 != $LANGUAGE
    WriteRegStr HKCU "${MANUPRODUCTKEY}" "Installer Language" $2
    Exec '"$EXEPATH" /LANG=$2'
    Quit
  ${EndIf}
FunctionEnd

; ---------------------------------------------------------------------------
; 2. Already installed: repair or uninstall / update from an older version /
;    a newer version is installed
Function KeuPageExisting
  ${If} $PassiveMode = 1
  ${OrIf} $KeuInstalled <> 1
    Abort
  ${EndIf}
  StrCpy $0 1
  Call KeuSteps
  Call KeuNewPage

  ${If} $KeuFlow == "update"
    !insertmacro KeuLabel ${KEU_M} 34 ${KEU_TW} 40 "$(keuUpdTitle)" $KeuFTitle ${KEU_TITLE}
    ; Versions stay left to right: 0.2.0 → 0.3.0
    !insertmacro KeuRect ${KEU_M} 82 ${KEU_TW} 28
    ${NSD_CreateLabel} $R6 $R7 $R8 $R9 "$ExistingVersion   →   ${VERSION}"
    Pop $R5
    SetCtlColors $R5 ${KEU_ACCENT} FFFFFF
    SendMessage $R5 ${WM_SETFONT} $KeuFSub 1
    !insertmacro KeuLtrReading $R5
    !insertmacro KeuLabel ${KEU_M} 122 ${KEU_TW} 70 "$(keuUpdText)" $KeuFBody ${KEU_TEXT}
    !insertmacro KeuLabel ${KEU_M} 198 ${KEU_TW} 44 "$(keuUpdNote)" $KeuFSmall ${KEU_MUTED}
    !insertmacro KeuButtons ${SW_HIDE} "$(keuUpdateBtn)" ${SW_SHOW}
  ${ElseIf} $KeuFlow == "newer"
    Push info
    Call KeuPageIcon
    !insertmacro KeuLabel ${KEU_M} 104 ${KEU_TW} 40 "$(keuNewerTitle)" $KeuFTitle ${KEU_TITLE}
    !insertmacro KeuLabel ${KEU_M} 150 ${KEU_TW} 90 "$(keuNewerText)" $KeuFBody ${KEU_TEXT}
    !insertmacro KeuButtons ${SW_HIDE} "$(keuCloseBtn)" ${SW_HIDE}
  ${Else}
    !insertmacro KeuLabel ${KEU_M} 34 ${KEU_TW} 40 "$(keuMaintTitle)" $KeuFTitle ${KEU_TITLE}
    !insertmacro KeuLabel ${KEU_M} 80 ${KEU_TW} 46 "$(keuMaintText)" $KeuFBody ${KEU_TEXT}

    !insertmacro KeuRect ${KEU_M} 136 ${KEU_TW} 26
    ${NSD_CreateRadioButton} $R6 $R7 $R8 $R9 "$(keuRepair)"
    Pop $KeuRadio1
    ${NSD_AddStyle} $KeuRadio1 ${WS_GROUP}
    SetCtlColors $KeuRadio1 1B1B1B FFFFFF
    SendMessage $KeuRadio1 ${WM_SETFONT} $KeuFBold 1
    SendMessage $KeuRadio1 ${BM_SETCHECK} ${BST_CHECKED} 0
    !insertmacro KeuLabel 62 162 402 44 "$(keuRepairDesc)" $KeuFBody ${KEU_MUTED}

    !insertmacro KeuRect ${KEU_M} 218 ${KEU_TW} 26
    ${NSD_CreateRadioButton} $R6 $R7 $R8 $R9 "$(keuUninstall)"
    Pop $R5
    SetCtlColors $R5 1B1B1B FFFFFF
    SendMessage $R5 ${WM_SETFONT} $KeuFBold 1
    !insertmacro KeuLabel 62 244 402 44 "$(keuUninstallDesc)" $KeuFBody ${KEU_MUTED}

    !insertmacro KeuButtons ${SW_HIDE} "$(keuNextBtn)" ${SW_SHOW}
  ${EndIf}
  nsDialogs::Show
FunctionEnd

Var KeuUninstallCmd
Var KeuUninstallCode
Function KeuPageExistingLeave
  ${If} $KeuFlow == "newer"
    Quit
  ${EndIf}
  ${If} $KeuFlow == "update"
    Return
  ${EndIf}
  ${NSD_GetState} $KeuRadio1 $0
  ${If} $0 = ${BST_CHECKED}
    StrCpy $KeuFlow "repair"
    Return
  ${EndIf}

  ; Uninstall: run the installed uninstaller (it shows its own progress), then say it is done
  HideWindow
  ClearErrors
  ReadRegStr $PreviousInstallDir SHCTX "${MANUPRODUCTKEY}" ""
  ReadRegStr $KeuUninstallCmd SHCTX "${UNINSTKEY}" "UninstallString"
  ExecWait '$KeuUninstallCmd /P _?=$PreviousInstallDir' $KeuUninstallCode
  BringToFront
  ${IfThen} ${Errors} ${|} StrCpy $KeuUninstallCode 2 ${|}
  ${If} $KeuUninstallCode <> 0
  ${OrIf} ${FileExists} "$PreviousInstallDir\${MAINBINARYNAME}.exe"
    ${If} $KeuUninstallCode <> 1 ; 1 = cancelled
      MessageBox MB_ICONEXCLAMATION "$(unableToUninstall)"
    ${EndIf}
    Abort
  ${EndIf}
  ; Run in place (`_?=`), the uninstaller cannot delete itself and its folder
  ${If} $PreviousInstallDir != ""
    Delete "$PreviousInstallDir\uninstall.exe"
    RMDir "$PreviousInstallDir"
  ${EndIf}
  StrCpy $KeuFlow "removed"
FunctionEnd

; 3. Removed (after "Uninstall" on the page above)
Function KeuPageRemoved
  ${If} $KeuFlow != "removed"
    Abort
  ${EndIf}
  StrCpy $0 3
  Call KeuSteps
  Call KeuNewPage
  Push check
  Call KeuPageIcon
  !insertmacro KeuLabel ${KEU_M} 104 ${KEU_TW} 40 "$(keuRemovedTitle)" $KeuFTitle ${KEU_TITLE}
  !insertmacro KeuLabel ${KEU_M} 150 ${KEU_TW} 70 "$(keuRemovedText)" $KeuFBody ${KEU_TEXT}
  !insertmacro KeuButtons ${SW_HIDE} "$(keuCloseBtn)" ${SW_HIDE}
  nsDialogs::Show
FunctionEnd

Function KeuPageRemovedLeave
  Quit
FunctionEnd

; ---------------------------------------------------------------------------
; 4. Install location (new installs only)
Function KeuPageLocation
  ${If} $PassiveMode = 1
  ${OrIf} $KeuFlow != "install"
    Abort
  ${EndIf}
  StrCpy $0 2
  Call KeuSteps
  Call KeuNewPage
  !insertmacro KeuLabel ${KEU_M} 34 ${KEU_TW} 40 "$(keuLocTitle)" $KeuFTitle ${KEU_TITLE}
  !insertmacro KeuLabel ${KEU_M} 80 ${KEU_TW} 46 "$(keuLocText)" $KeuFBody ${KEU_TEXT}

  ; The folder is always left to right
  !insertmacro KeuRect ${KEU_M} 136 326 28
  nsDialogs::CreateControl EDIT ${DEFAULT_STYLES}|${WS_TABSTOP}|${ES_AUTOHSCROLL} ${WS_EX_CLIENTEDGE} $R6 $R7 $R8 $R9 "$INSTDIR"
  Pop $KeuDirBox
  SendMessage $KeuDirBox ${WM_SETFONT} $KeuFBody 1
  !insertmacro KeuLtr $KeuDirBox
  ${NSD_OnChange} $KeuDirBox KeuDirChanged
  !insertmacro KeuRect 372 135 92 30
  ${NSD_CreateButton} $R6 $R7 $R8 $R9 "$(keuChange)"
  Pop $R5
  SendMessage $R5 ${WM_SETFONT} $KeuFBody 1
  ${NSD_OnClick} $R5 KeuBrowse

  !insertmacro KeuLabel ${KEU_M} 172 ${KEU_TW} 22 "" $KeuFSmall ${KEU_MUTED}
  StrCpy $KeuSpaceLabel $R5
  Call KeuShowSpace

  !insertmacro KeuRect ${KEU_M} 214 ${KEU_TW} 26
  ${NSD_CreateCheckbox} $R6 $R7 $R8 $R9 "$(keuDesktop)"
  Pop $KeuDeskBox
  SetCtlColors $KeuDeskBox 1B1B1B FFFFFF
  SendMessage $KeuDeskBox ${WM_SETFONT} $KeuFBody 1
  ${If} $KeuDesktop = 1
    ${NSD_Check} $KeuDeskBox
  ${EndIf}

  !insertmacro KeuButtons ${SW_SHOW} "$(keuInstallBtn)" ${SW_SHOW}
  nsDialogs::Show
FunctionEnd

Function KeuBrowse
  Pop $0
  ${NSD_GetText} $KeuDirBox $1
  nsDialogs::SelectFolderDialog "$(keuChooseFolder)" "$1"
  Pop $1
  ${If} $1 == error
  ${OrIf} $1 == ""
    Return
  ${EndIf}
  ; Install into a KEU folder inside the chosen one
  ${GetFileName} "$1" $2
  ${If} $2 != "${PRODUCTNAME}"
    StrCpy $1 "$1\${PRODUCTNAME}"
  ${EndIf}
  ${NSD_SetText} $KeuDirBox $1
  Call KeuShowSpace
FunctionEnd

Function KeuDirChanged
  Pop $0
  Call KeuShowSpace
FunctionEnd

Function KeuShowSpace
  ${NSD_GetText} $KeuDirBox $0
  StrCpy $1 $0 3 ; drive, e.g. C:
  IntOp $2 ${ESTIMATEDSIZE} / 1024
  ${If} $2 < 1
    StrCpy $2 1
  ${EndIf}
  ClearErrors
  ${DriveSpace} "$1" "/D=F /S=M" $3
  ${If} ${Errors}
    StrCpy $3 ""
  ${EndIf}
  ${If} $3 == ""
    ${NSD_SetText} $KeuSpaceLabel "$(keuSpaceNeeded) $2 MB"
  ${ElseIf} $3 > 10240
    IntOp $3 $3 / 1024
    ${NSD_SetText} $KeuSpaceLabel "$(keuSpaceNeeded) $2 MB          $(keuSpaceFree) $3 GB"
  ${Else}
    ${NSD_SetText} $KeuSpaceLabel "$(keuSpaceNeeded) $2 MB          $(keuSpaceFree) $3 MB"
  ${EndIf}
FunctionEnd

Function KeuPageLocationLeave
  ${NSD_GetText} $KeuDirBox $0
  ${If} $0 == ""
    Abort
  ${EndIf}
  StrCpy $INSTDIR $0
  ${NSD_GetState} $KeuDeskBox $KeuDesktop
  ${If} $KeuDesktop <> 1
    StrCpy $KeuDesktop 0
  ${EndIf}
FunctionEnd

; ---------------------------------------------------------------------------
; 6. Finished (installed, repaired or updated)
Function KeuPageFinish
  ${If} $PassiveMode = 1
    Abort
  ${EndIf}
  ${If} $KeuFlow == "install"
    StrCpy $0 4
    StrCpy $1 "$(keuDoneTitle)"
    StrCpy $2 "$(keuDoneText)"
  ${ElseIf} $KeuFlow == "update"
    StrCpy $0 3
    StrCpy $1 "$(keuUpdatedTitle)"
    StrCpy $2 "$(keuUpdatedText)"
  ${Else}
    StrCpy $0 3
    StrCpy $1 "$(keuRepairedTitle)"
    StrCpy $2 "$(keuRepairedText)"
  ${EndIf}
  Push $1
  Push $2
  Call KeuSteps
  Pop $2
  Pop $1
  Call KeuNewPage
  Push check
  Call KeuPageIcon
  !insertmacro KeuLabel ${KEU_M} 104 ${KEU_TW} 40 "$1" $KeuFTitle ${KEU_TITLE}
  !insertmacro KeuLabel ${KEU_M} 150 ${KEU_TW} 50 "$2" $KeuFBody ${KEU_TEXT}
  !insertmacro KeuRect ${KEU_M} 212 ${KEU_TW} 26
  ${NSD_CreateCheckbox} $R6 $R7 $R8 $R9 "$(keuOpenNow)"
  Pop $KeuRunBox
  SetCtlColors $KeuRunBox 1B1B1B FFFFFF
  SendMessage $KeuRunBox ${WM_SETFONT} $KeuFBody 1
  ${NSD_Check} $KeuRunBox
  !insertmacro KeuButtons ${SW_HIDE} "$(keuFinishBtn)" ${SW_HIDE}
  nsDialogs::Show
FunctionEnd

Function KeuPageFinishLeave
  ${NSD_GetState} $KeuRunBox $0
  ${If} $0 = ${BST_CHECKED}
    Call RunMainBinary
  ${EndIf}
FunctionEnd

; ---------------------------------------------------------------------------
; Uninstaller: 1. confirm
Function un.KeuPageConfirm
  ${If} $PassiveMode = 1
    Abort
  ${EndIf}
  StrCpy $KeuFlow "uninstall"
  StrCpy $0 1
  Call un.KeuSteps
  Call un.KeuNewPage
  !insertmacro KeuLabel ${KEU_M} 34 ${KEU_TW} 40 "$(keuUnTitle)" $KeuFTitle ${KEU_TITLE}
  !insertmacro KeuLabel ${KEU_M} 80 ${KEU_TW} 66 "$(keuUnText)" $KeuFBody ${KEU_TEXT}
  !insertmacro KeuRect ${KEU_M} 154 ${KEU_TW} 28
  nsDialogs::CreateControl EDIT ${DEFAULT_STYLES}|${ES_AUTOHSCROLL}|${ES_READONLY} ${WS_EX_CLIENTEDGE} $R6 $R7 $R8 $R9 "$INSTDIR"
  Pop $R5
  !insertmacro KeuLtr $R5
  SendMessage $R5 ${WM_SETFONT} $KeuFBody 1
  !insertmacro KeuRect ${KEU_M} 198 ${KEU_TW} 26
  ${NSD_CreateCheckbox} $R6 $R7 $R8 $R9 "$(keuUnData)"
  Pop $KeuDataBox
  SetCtlColors $KeuDataBox 1B1B1B FFFFFF
  SendMessage $KeuDataBox ${WM_SETFONT} $KeuFBody 1
  ${If} $DeleteAppDataCheckboxState = 1
    ${NSD_Check} $KeuDataBox
  ${EndIf}
  !insertmacro KeuButtons ${SW_HIDE} "$(keuUninstallBtn)" ${SW_SHOW}
  nsDialogs::Show
FunctionEnd

Function un.KeuPageConfirmLeave
  ${NSD_GetState} $KeuDataBox $0
  ${If} $0 = ${BST_CHECKED}
    StrCpy $DeleteAppDataCheckboxState 1
  ${Else}
    StrCpy $DeleteAppDataCheckboxState 0
  ${EndIf}
FunctionEnd

Function un.KeuInstFilesPre
  StrCpy $KeuFlow "uninstall"
FunctionEnd

; 3. removed
Function un.KeuPageDone
  ${If} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    Abort
  ${EndIf}
  StrCpy $0 3
  Call un.KeuSteps
  Call un.KeuNewPage
  Push check
  Call un.KeuPageIcon
  !insertmacro KeuLabel ${KEU_M} 104 ${KEU_TW} 40 "$(keuRemovedTitle)" $KeuFTitle ${KEU_TITLE}
  !insertmacro KeuLabel ${KEU_M} 150 ${KEU_TW} 70 "$(keuRemovedText)" $KeuFBody ${KEU_TEXT}
  !insertmacro KeuButtons ${SW_HIDE} "$(keuCloseBtn)" ${SW_HIDE}
  nsDialogs::Show
FunctionEnd
