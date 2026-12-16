; KEU setup look: a 720x488 window (at 100% display scale, larger on high-DPI screens),
; a blue side panel with the KEU logo and the steps on every page, and KEU's own pages
; (welcome, already installed / update / newer version, install location, installing,
; finished, and the uninstaller's confirm, removing and removed pages).
;
; Sizes are written for 96 DPI and scaled with the window's DPI. In Kurdish (right to
; left) nsDialogs mirrors the pages itself; controls placed here by hand are mirrored
; with KeuPlace.
;
; Included by installer.nsi after the variables and language strings it uses.

!define /ifndef SS_CENTER 0x1
!define /ifndef SS_RIGHT 0x2
!define /ifndef SS_BITMAP 0xE
!define /ifndef SS_NOPREFIX 0x80
!define /ifndef SS_CENTERIMAGE 0x200
!define /ifndef WS_EX_RTLREADING 0x2000
!define /ifndef STM_SETIMAGE 0x172

; Design sizes (96 DPI)
!define KEU_W 720        ; client width
!define KEU_H 488        ; client height
!define KEU_PANEL 220    ; side panel width
!define KEU_CONTENT 428  ; height above the button bar
!define KEU_PAGE 500     ; page width (KEU_W - KEU_PANEL)
!define KEU_TOP 250      ; height of the panel picture; the steps start below it
!define KEU_ROW 34       ; height of one step row
!define KEU_M 36         ; page margin
!define KEU_TW 428       ; text width on a page (KEU_PAGE - 2 * KEU_M)

; Colours
!define KEU_PANELBG 0A4C8F
!define KEU_TITLE 0A3D75
!define KEU_ACCENT 0B5CAD
!define KEU_TEXT 3D3D3D
!define KEU_MUTED 6B6B6B

Var KeuDpi
Var KeuScale       ; 100, 125, 150, 175 or 200: which pictures to use
Var KeuFTitle
Var KeuFSub
Var KeuFBody
Var KeuFBold
Var KeuFSmall
Var KeuFMark
Var KeuMark1
Var KeuMark2
Var KeuMark3
Var KeuMark4
Var KeuStep1
Var KeuStep2
Var KeuStep3
Var KeuStep4
Var KeuVerLabel
Var KeuPage        ; the current nsDialogs page
Var KeuFlow        ; install, repair, update, newer, removed (setup) or uninstall
Var KeuInstalled   ; 1 when KEU is already on this computer
Var KeuDesktop     ; 1 = create the desktop shortcut
Var KeuDirBox
Var KeuSpaceLabel
Var KeuDeskBox
Var KeuRunBox
Var KeuRadio1
Var KeuLangList
Var KeuDataBox

; Scales a design size to the window's DPI
!macro KeuPx v out
  IntOp ${out} ${v} * $KeuDpi
  IntOp ${out} ${out} / 96
!macroend

; A page rectangle in $R6..$R9 (nsDialogs mirrors it in Kurdish)
!macro KeuRect x y w h
  !insertmacro KeuPx ${x} $R6
  !insertmacro KeuPx ${y} $R7
  !insertmacro KeuPx ${w} $R8
  !insertmacro KeuPx ${h} $R9
!macroend

; Moves a control placed by hand, mirrored inside a parent `pw` wide in Kurdish
!macro KeuPlace hwnd x y w h pw
  StrCpy $R6 ${x}
  ${If} $(^RTL) = 1
    IntOp $R6 ${pw} - ${x}
    IntOp $R6 $R6 - ${w}
  ${EndIf}
  !insertmacro KeuPx $R6 $R6
  !insertmacro KeuPx ${y} $R7
  !insertmacro KeuPx ${w} $R8
  !insertmacro KeuPx ${h} $R9
  System::Call 'user32::SetWindowPos(p ${hwnd}, p 0, i R6, i R7, i R8, i R9, i 0x14)'
!macroend

; A text label on a page, handle in $R5
!macro KeuLabel x y w h text font color
  !insertmacro KeuRect ${x} ${y} ${w} ${h}
  ${NSD_CreateLabel} $R6 $R7 $R8 $R9 "${text}"
  Pop $R5
  SetCtlColors $R5 ${color} FFFFFF
  SendMessage $R5 ${WM_SETFONT} ${font} 1
!macroend

; Folders and version numbers read left to right, also in Kurdish
!macro KeuLtrReading hwnd
  ${If} $(^RTL) = 1
    System::Call 'user32::GetWindowLongW(p ${hwnd}, i -20) i .R4'
    IntOp $R4 $R4 & 0xFFFFDFFF
    System::Call 'user32::SetWindowLongW(p ${hwnd}, i -20, i R4)'
  ${EndIf}
!macroend
!macro KeuLtr hwnd
  ${If} $(^RTL) = 1
    System::Call 'user32::GetWindowLongW(p ${hwnd}, i -20) i .R4'
    IntOp $R4 $R4 & 0xFFFF8FFF ; no RTLREADING, RIGHT, LEFTSCROLLBAR
    System::Call 'user32::SetWindowLongW(p ${hwnd}, i -20, i R4)'
    System::Call 'user32::GetWindowLongW(p ${hwnd}, i -16) i .R4'
    IntOp $R4 $R4 & 0xFFFFFFFD ; no ES_RIGHT
    System::Call 'user32::SetWindowLongW(p ${hwnd}, i -16, i R4)'
  ${EndIf}
!macroend

; Shows or hides Back and Cancel and sets Next's text
!macro KeuButtons back next cancel
  GetDlgItem $R5 $HWNDPARENT 3
  ShowWindow $R5 ${back}
  GetDlgItem $R5 $HWNDPARENT 1
  SendMessage $R5 ${WM_SETTEXT} 0 "STR:${next}"
  GetDlgItem $R5 $HWNDPARENT 2
  ShowWindow $R5 ${cancel}
!macroend

; Everything below exists twice: for the setup and (with the un. prefix) the uninstaller
!macro KEU_UI UN

; A label on the main window (the side panel), handle in $R5. align: 0 = start, 1 = centre
Function ${UN}KeuMainLabel
  Pop $R4 ; align
  StrCpy $R3 0x50000280 ; WS_CHILD | WS_VISIBLE | SS_NOPREFIX | SS_CENTERIMAGE
  StrCpy $R2 0
  ${If} $R4 = 1
    IntOp $R3 $R3 | ${SS_CENTER}
  ${ElseIf} $(^RTL) = 1
    IntOp $R3 $R3 | ${SS_RIGHT}
    StrCpy $R2 ${WS_EX_RTLREADING}
  ${EndIf}
  System::Call 'user32::CreateWindowExW(i R2, w "STATIC", w "", i R3, i 0, i 0, i 10, i 10, p $HWNDPARENT, p 0, p 0, p 0) p .R5'
  SetCtlColors $R5 FFFFFF ${KEU_PANELBG}
FunctionEnd

; Loads img\<name>-<scale>.bmp at `size` design pixels into a bitmap control (handle on the stack)
Function ${UN}KeuSetPicture
  Pop $R4 ; height
  Pop $R3 ; width
  Pop $R2 ; name
  Pop $R1 ; control
  !insertmacro KeuPx $R3 $R3
  !insertmacro KeuPx $R4 $R4
  System::Call 'user32::LoadImageW(p 0, w "$PLUGINSDIR\keu-$R2-$KeuScale.bmp", i 0, i R3, i R4, i 0x10) p .R2'
  SendMessage $R1 ${STM_SETIMAGE} 0 $R2
FunctionEnd

Function ${UN}KeuGuiInit
  System::Call 'user32::GetDpiForWindow(p $HWNDPARENT) i .r0'
  ${If} $0 < 96
    StrCpy $0 96
  ${EndIf}
  StrCpy $KeuDpi $0
  ${If} $KeuDpi <= 108
    StrCpy $KeuScale 100
  ${ElseIf} $KeuDpi <= 132
    StrCpy $KeuScale 125
  ${ElseIf} $KeuDpi <= 156
    StrCpy $KeuScale 150
  ${ElseIf} $KeuDpi <= 180
    StrCpy $KeuScale 175
  ${Else}
    StrCpy $KeuScale 200
  ${EndIf}

  CreateFont $KeuFTitle "Segoe UI Semibold" 16 600
  CreateFont $KeuFSub "Segoe UI" 11 400
  CreateFont $KeuFBody "Segoe UI" 10 400
  CreateFont $KeuFBold "Segoe UI Semibold" 10 600
  CreateFont $KeuFSmall "Segoe UI" 9 400
  CreateFont $KeuFMark "Segoe UI Symbol" 12 400

  ; New window size, keeping its centre
  !insertmacro KeuPx ${KEU_W} $8
  !insertmacro KeuPx ${KEU_H} $9
  System::Call '*(i,i,i,i) p .r1'
  System::Call 'user32::GetWindowRect(p $HWNDPARENT, p r1)'
  System::Call '*$1(i .r2, i .r3, i .r4, i .r5)'
  System::Call 'user32::GetClientRect(p $HWNDPARENT, p r1)'
  System::Call '*$1(i, i, i .r6, i .r7)'
  System::Free $1
  IntOp $R0 $4 - $2
  IntOp $R0 $R0 - $6
  IntOp $8 $8 + $R0 ; window width
  IntOp $R0 $5 - $3
  IntOp $R0 $R0 - $7
  IntOp $9 $9 + $R0 ; window height
  IntOp $R0 $2 + $4
  IntOp $R0 $R0 / 2
  IntOp $R1 $8 / 2
  IntOp $R0 $R0 - $R1
  IntOp $R2 $3 + $5
  IntOp $R2 $R2 / 2
  IntOp $R1 $9 / 2
  IntOp $R2 $R2 - $R1
  ${If} $R2 < 0
    StrCpy $R2 0
  ${EndIf}
  ${If} $R0 < 0
    StrCpy $R0 0
  ${EndIf}
  System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i R0, i R2, i r8, i r9, i 0x14)'

  ; Hide the classic header, its lines and the branding text
  !insertmacro KEU_HIDE_ITEM 1034
  !insertmacro KEU_HIDE_ITEM 1035
  !insertmacro KEU_HIDE_ITEM 1036
  !insertmacro KEU_HIDE_ITEM 1037
  !insertmacro KEU_HIDE_ITEM 1038
  !insertmacro KEU_HIDE_ITEM 1039
  !insertmacro KEU_HIDE_ITEM 1046
  !insertmacro KEU_HIDE_ITEM 1028
  !insertmacro KEU_HIDE_ITEM 1256

  ; Page area next to the panel, the line above the buttons, the buttons
  GetDlgItem $0 $HWNDPARENT 1018
  !insertmacro KeuPlace $0 ${KEU_PANEL} 0 ${KEU_PAGE} ${KEU_CONTENT} ${KEU_W}
  GetDlgItem $0 $HWNDPARENT 1044
  !insertmacro KeuPlace $0 ${KEU_PANEL} 0 ${KEU_PAGE} ${KEU_CONTENT} ${KEU_W}
  GetDlgItem $0 $HWNDPARENT 1045
  !insertmacro KeuPlace $0 0 ${KEU_CONTENT} ${KEU_W} 2 ${KEU_W}
  ShowWindow $0 ${SW_SHOW}
  GetDlgItem $0 $HWNDPARENT 2
  !insertmacro KeuPlace $0 610 443 92 30 ${KEU_W}
  GetDlgItem $0 $HWNDPARENT 1
  !insertmacro KeuPlace $0 510 443 92 30 ${KEU_W}
  GetDlgItem $0 $HWNDPARENT 3
  !insertmacro KeuPlace $0 410 443 92 30 ${KEU_W}

  ; Side panel: picture on top, then four step rows and the version (they tile the
  ; panel, so nothing overlaps)
  System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x5000000E, i 0, i 0, i 10, i 10, p $HWNDPARENT, p 0, p 0, p 0) p .r0'
  Push $0
  Push side
  Push ${KEU_PANEL}
  Push ${KEU_TOP}
  Call ${UN}KeuSetPicture
  !insertmacro KeuPlace $0 0 0 ${KEU_PANEL} ${KEU_TOP} ${KEU_W}

  !insertmacro KEU_STEP_ROW "${UN}" 1 $KeuMark1 $KeuStep1
  !insertmacro KEU_STEP_ROW "${UN}" 2 $KeuMark2 $KeuStep2
  !insertmacro KEU_STEP_ROW "${UN}" 3 $KeuMark3 $KeuStep3
  !insertmacro KEU_STEP_ROW "${UN}" 4 $KeuMark4 $KeuStep4

  Push 1
  Call ${UN}KeuMainLabel
  StrCpy $KeuVerLabel $R5
  SetCtlColors $KeuVerLabel B9CFE8 ${KEU_PANELBG}
  SendMessage $KeuVerLabel ${WM_SETFONT} $KeuFSmall 1
  SendMessage $KeuVerLabel ${WM_SETTEXT} 0 "STR:$(keuVersion)"
  IntOp $1 ${KEU_ROW} * 4
  IntOp $1 $1 + ${KEU_TOP}
  IntOp $2 ${KEU_CONTENT} - $1
  !insertmacro KeuPlace $KeuVerLabel 0 $1 ${KEU_PANEL} $2 ${KEU_W}
FunctionEnd

; Sets one step row. Stack: index (1-4), text, state (0 = to do, 1 = now, 2 = done)
Function ${UN}KeuStepRow
  Pop $R2 ; state
  Pop $R1 ; text
  Pop $R0 ; index
  ${If} $R0 = 1
    StrCpy $R3 $KeuMark1
    StrCpy $R4 $KeuStep1
  ${ElseIf} $R0 = 2
    StrCpy $R3 $KeuMark2
    StrCpy $R4 $KeuStep2
  ${ElseIf} $R0 = 3
    StrCpy $R3 $KeuMark3
    StrCpy $R4 $KeuStep3
  ${Else}
    StrCpy $R3 $KeuMark4
    StrCpy $R4 $KeuStep4
  ${EndIf}
  ${If} $R1 == ""
    StrCpy $R5 ""
  ${ElseIf} $R2 = 2
    StrCpy $R5 "✔"
  ${ElseIf} $R2 = 1
    ; ❶ ❷ ❸ ❹
    ${If} $R0 = 1
      StrCpy $R5 "❶"
    ${ElseIf} $R0 = 2
      StrCpy $R5 "❷"
    ${ElseIf} $R0 = 3
      StrCpy $R5 "❸"
    ${Else}
      StrCpy $R5 "❹"
    ${EndIf}
  ${Else}
    ; ① ② ③ ④
    ${If} $R0 = 1
      StrCpy $R5 "①"
    ${ElseIf} $R0 = 2
      StrCpy $R5 "②"
    ${ElseIf} $R0 = 3
      StrCpy $R5 "③"
    ${Else}
      StrCpy $R5 "④"
    ${EndIf}
  ${EndIf}
  ${If} $R2 = 1
    SetCtlColors $R3 FFFFFF ${KEU_PANELBG}
    SetCtlColors $R4 FFFFFF ${KEU_PANELBG}
    SendMessage $R4 ${WM_SETFONT} $KeuFBold 0
  ${ElseIf} $R2 = 2
    SetCtlColors $R3 CFE0F2 ${KEU_PANELBG}
    SetCtlColors $R4 CFE0F2 ${KEU_PANELBG}
    SendMessage $R4 ${WM_SETFONT} $KeuFBody 0
  ${Else}
    SetCtlColors $R3 86A9D0 ${KEU_PANELBG}
    SetCtlColors $R4 86A9D0 ${KEU_PANELBG}
    SendMessage $R4 ${WM_SETFONT} $KeuFBody 0
  ${EndIf}
  SendMessage $R3 ${WM_SETTEXT} 0 "STR:$R5"
  SendMessage $R4 ${WM_SETTEXT} 0 "STR:$R1"
  System::Call 'user32::InvalidateRect(p R3, p 0, i 1)'
  System::Call 'user32::InvalidateRect(p R4, p 0, i 1)'
FunctionEnd

; Shows the steps of $KeuFlow with step $0 as the current one
Function ${UN}KeuSteps
  ${If} $KeuFlow == "install"
    StrCpy $1 "$(keuStWelcome)"
    StrCpy $2 "$(keuStLocation)"
    StrCpy $3 "$(keuStInstalling)"
    StrCpy $4 "$(keuStDone)"
  ${ElseIf} $KeuFlow == "update"
    StrCpy $1 "$(keuStUpdate)"
    StrCpy $2 "$(keuStInstalling)"
    StrCpy $3 "$(keuStDone)"
    StrCpy $4 ""
  ${ElseIf} $KeuFlow == "uninstall"
    StrCpy $1 "$(keuStConfirm)"
    StrCpy $2 "$(keuStRemoving)"
    StrCpy $3 "$(keuStDone)"
    StrCpy $4 ""
  ${Else} ; repair, newer, removed
    StrCpy $1 "$(keuStChoose)"
    StrCpy $2 "$(keuStWorking)"
    StrCpy $3 "$(keuStDone)"
    StrCpy $4 ""
  ${EndIf}
  !insertmacro KEU_STEP "${UN}" 1 $1
  !insertmacro KEU_STEP "${UN}" 2 $2
  !insertmacro KEU_STEP "${UN}" 3 $3
  !insertmacro KEU_STEP "${UN}" 4 $4
FunctionEnd

; Creates a white nsDialogs page in $KeuPage
Function ${UN}KeuNewPage
  nsDialogs::Create 1018
  Pop $KeuPage
  ${If} $KeuPage == error
    Abort
  ${EndIf}
  ${If} $(^RTL) = 1
    nsDialogs::SetRTL $(^RTL)
  ${EndIf}
  SetCtlColors $KeuPage "" FFFFFF
FunctionEnd

; A picture (check or info) at the top of a page
Function ${UN}KeuPageIcon
  Pop $R0 ; name
  !insertmacro KeuRect ${KEU_M} 34 56 56
  ${NSD_CreateBitmap} $R6 $R7 $R8 $R9 ""
  Pop $R1
  Push $R1
  Push $R0
  Push 56
  Push 56
  Call ${UN}KeuSetPicture
FunctionEnd

; The installing / removing page: built-in progress page, rearranged
Function ${UN}KeuInstFilesShow
  ${If} $KeuFlow == "install"
    StrCpy $0 3
    StrCpy $1 "$(keuInstallingTitle)"
  ${ElseIf} $KeuFlow == "update"
    StrCpy $0 2
    StrCpy $1 "$(keuUpdatingTitle)"
  ${ElseIf} $KeuFlow == "uninstall"
    StrCpy $0 2
    StrCpy $1 "$(keuRemovingTitle)"
  ${Else}
    StrCpy $0 2
    StrCpy $1 "$(keuRepairingTitle)"
  ${EndIf}
  Push $1
  Call ${UN}KeuSteps
  Pop $1
  !insertmacro KeuButtons ${SW_SHOW} "$(^NextBtn)" ${SW_SHOW}

  FindWindow $2 "#32770" "" $HWNDPARENT
  !insertmacro KeuPx ${KEU_PAGE} $3
  !insertmacro KeuPx ${KEU_CONTENT} $4
  System::Call 'user32::SetWindowPos(p r2, p 0, i 0, i 0, i r3, i r4, i 0x16)'
  SetCtlColors $2 "" FFFFFF

  GetDlgItem $3 $2 1016
  ShowWindow $3 ${SW_HIDE}
  GetDlgItem $3 $2 1027
  ShowWindow $3 ${SW_HIDE}
  GetDlgItem $3 $2 1006
  SetCtlColors $3 ${KEU_MUTED} FFFFFF
  SendMessage $3 ${WM_SETFONT} $KeuFBody 1
  !insertmacro KeuPlace $3 ${KEU_M} 140 ${KEU_TW} 22 ${KEU_PAGE}
  GetDlgItem $3 $2 1004
  !insertmacro KeuPlace $3 ${KEU_M} 168 ${KEU_TW} 8 ${KEU_PAGE}
  ; In Kurdish the bar fills from the right, like the rest of the page
  ${If} $(^RTL) = 1
    System::Call 'user32::GetWindowLongW(p r3, i -20) i .r4'
    IntOp $4 $4 | 0x400000 ; WS_EX_LAYOUTRTL
    System::Call 'user32::SetWindowLongW(p r3, i -20, i r4)'
    System::Call 'user32::InvalidateRect(p r3, p 0, i 1)'
  ${EndIf}

  StrCpy $5 0x50000080 ; WS_CHILD | WS_VISIBLE | SS_NOPREFIX
  StrCpy $6 0
  ${If} $(^RTL) = 1
    IntOp $5 $5 | ${SS_RIGHT}
    StrCpy $6 ${WS_EX_RTLREADING}
  ${EndIf}
  System::Call 'user32::CreateWindowExW(i r6, w "STATIC", w "$1", i r5, i 0, i 0, i 10, i 10, p r2, p 0, p 0, p 0) p .r3'
  SetCtlColors $3 ${KEU_TITLE} FFFFFF
  SendMessage $3 ${WM_SETFONT} $KeuFTitle 1
  !insertmacro KeuPlace $3 ${KEU_M} 34 ${KEU_TW} 40 ${KEU_PAGE}
  System::Call 'user32::CreateWindowExW(i r6, w "STATIC", w "$(keuWait)", i r5, i 0, i 0, i 10, i 10, p r2, p 0, p 0, p 0) p .r3'
  SetCtlColors $3 ${KEU_TEXT} FFFFFF
  SendMessage $3 ${WM_SETFONT} $KeuFBody 1
  !insertmacro KeuPlace $3 ${KEU_M} 80 ${KEU_TW} 44 ${KEU_PAGE}
FunctionEnd

!macroend

!macro KEU_HIDE_ITEM id
  GetDlgItem $0 $HWNDPARENT ${id}
  ${If} $0 <> 0
    ShowWindow $0 ${SW_HIDE}
  ${EndIf}
!macroend

; One step row: marker label then text label, KEU_ROW high
!macro KEU_STEP_ROW UN n mark text
  Push 1
  Call ${UN}KeuMainLabel
  StrCpy ${mark} $R5
  SendMessage ${mark} ${WM_SETFONT} $KeuFMark 1
  Push 0
  Call ${UN}KeuMainLabel
  StrCpy ${text} $R5
  SendMessage ${text} ${WM_SETFONT} $KeuFBody 1
  IntOp $1 ${n} - 1
  IntOp $1 $1 * ${KEU_ROW}
  IntOp $1 $1 + ${KEU_TOP}
  !insertmacro KeuPlace ${mark} 0 $1 52 ${KEU_ROW} ${KEU_W}
  !insertmacro KeuPlace ${text} 52 $1 168 ${KEU_ROW} ${KEU_W}
!macroend

!macro KEU_STEP UN n text
  Push ${n}
  Push "${text}"
  ${If} ${n} < $0
    Push 2
  ${ElseIf} ${n} = $0
    Push 1
  ${Else}
    Push 0
  ${EndIf}
  Call ${UN}KeuStepRow
!macroend

; Pictures used by the pages, extracted in .onInit / un.onInit
!macro KEU_PICTURES
  InitPluginsDir
  File "/oname=$PLUGINSDIR\keu-side-100.bmp" "${TAURIDIR}\nsis\img\side-100.bmp"
  File "/oname=$PLUGINSDIR\keu-side-125.bmp" "${TAURIDIR}\nsis\img\side-125.bmp"
  File "/oname=$PLUGINSDIR\keu-side-150.bmp" "${TAURIDIR}\nsis\img\side-150.bmp"
  File "/oname=$PLUGINSDIR\keu-side-175.bmp" "${TAURIDIR}\nsis\img\side-175.bmp"
  File "/oname=$PLUGINSDIR\keu-side-200.bmp" "${TAURIDIR}\nsis\img\side-200.bmp"
  File "/oname=$PLUGINSDIR\keu-check-100.bmp" "${TAURIDIR}\nsis\img\check-100.bmp"
  File "/oname=$PLUGINSDIR\keu-check-125.bmp" "${TAURIDIR}\nsis\img\check-125.bmp"
  File "/oname=$PLUGINSDIR\keu-check-150.bmp" "${TAURIDIR}\nsis\img\check-150.bmp"
  File "/oname=$PLUGINSDIR\keu-check-175.bmp" "${TAURIDIR}\nsis\img\check-175.bmp"
  File "/oname=$PLUGINSDIR\keu-check-200.bmp" "${TAURIDIR}\nsis\img\check-200.bmp"
  File "/oname=$PLUGINSDIR\keu-info-100.bmp" "${TAURIDIR}\nsis\img\info-100.bmp"
  File "/oname=$PLUGINSDIR\keu-info-125.bmp" "${TAURIDIR}\nsis\img\info-125.bmp"
  File "/oname=$PLUGINSDIR\keu-info-150.bmp" "${TAURIDIR}\nsis\img\info-150.bmp"
  File "/oname=$PLUGINSDIR\keu-info-175.bmp" "${TAURIDIR}\nsis\img\info-175.bmp"
  File "/oname=$PLUGINSDIR\keu-info-200.bmp" "${TAURIDIR}\nsis\img\info-200.bmp"
!macroend
