;Language: Kurdish Sorani (1170), KEU
;By Joost Verburg

!insertmacro LANGFILE "Sorani" "Kurdish (Sorani)" "کوردی" "Kurdi" ; See \Include\LangFile.nsh for a description of these parameters

!ifdef MUI_WELCOMEPAGE
  ${LangFileString} MUI_TEXT_WELCOME_INFO_TITLE "بەخێربێیت بۆ دامەزراندنی $(^NameDA)"
  ${LangFileString} MUI_TEXT_WELCOME_INFO_TEXT "ئەم بەرنامەیە $(^NameDA) لەسەر ئەم کۆمپیوتەرە دادەمەزرێنێت.$\r$\n$\r$\n$_CLICK"
!endif

!ifdef MUI_UNWELCOMEPAGE
  ${LangFileString} MUI_UNTEXT_WELCOME_INFO_TITLE "بەخێربێیت بۆ لابردنی $(^NameDA)"
  ${LangFileString} MUI_UNTEXT_WELCOME_INFO_TEXT "پێش لابردن دڵنیابە کە $(^NameDA) کراوە نییە.$\r$\n$\r$\n$_CLICK"
!endif

!ifdef MUI_LICENSEPAGE
  ${LangFileString} MUI_TEXT_LICENSE_TITLE "License Agreement"
  ${LangFileString} MUI_TEXT_LICENSE_SUBTITLE "Please review the license terms before installing $(^NameDA)."
  ${LangFileString} MUI_INNERTEXT_LICENSE_BOTTOM "If you accept the terms of the agreement, click I Agree to continue. You must accept the agreement to install $(^NameDA)."
  ${LangFileString} MUI_INNERTEXT_LICENSE_BOTTOM_CHECKBOX "If you accept the terms of the agreement, click the check box below. You must accept the agreement to install $(^NameDA). $_CLICK"
  ${LangFileString} MUI_INNERTEXT_LICENSE_BOTTOM_RADIOBUTTONS "If you accept the terms of the agreement, select the first option below. You must accept the agreement to install $(^NameDA). $_CLICK"
!endif

!ifdef MUI_UNLICENSEPAGE
  ${LangFileString} MUI_UNTEXT_LICENSE_TITLE "License Agreement"
  ${LangFileString} MUI_UNTEXT_LICENSE_SUBTITLE "Please review the license terms before uninstalling $(^NameDA)."
  ${LangFileString} MUI_UNINNERTEXT_LICENSE_BOTTOM "If you accept the terms of the agreement, click I Agree to continue. You must accept the agreement to uninstall $(^NameDA)."
  ${LangFileString} MUI_UNINNERTEXT_LICENSE_BOTTOM_CHECKBOX "If you accept the terms of the agreement, click the check box below. You must accept the agreement to uninstall $(^NameDA). $_CLICK"
  ${LangFileString} MUI_UNINNERTEXT_LICENSE_BOTTOM_RADIOBUTTONS "If you accept the terms of the agreement, select the first option below. You must accept the agreement to uninstall $(^NameDA). $_CLICK"
!endif

!ifdef MUI_LICENSEPAGE | MUI_UNLICENSEPAGE
  ${LangFileString} MUI_INNERTEXT_LICENSE_TOP "Press Page Down to see the rest of the agreement."
!endif

!ifdef MUI_COMPONENTSPAGE
  ${LangFileString} MUI_TEXT_COMPONENTS_TITLE "Choose Components"
  ${LangFileString} MUI_TEXT_COMPONENTS_SUBTITLE "Choose which features of $(^NameDA) you want to install."
!endif

!ifdef MUI_UNCOMPONENTSPAGE
  ${LangFileString} MUI_UNTEXT_COMPONENTS_TITLE "Choose Components"
  ${LangFileString} MUI_UNTEXT_COMPONENTS_SUBTITLE "Choose which features of $(^NameDA) you want to uninstall."
!endif

!ifdef MUI_COMPONENTSPAGE | MUI_UNCOMPONENTSPAGE
  ${LangFileString} MUI_INNERTEXT_COMPONENTS_DESCRIPTION_TITLE "Description"
  !ifndef NSIS_CONFIG_COMPONENTPAGE_ALTERNATIVE
    ${LangFileString} MUI_INNERTEXT_COMPONENTS_DESCRIPTION_INFO "Position your mouse over a component to see its description."
  !else
    ${LangFileString} MUI_INNERTEXT_COMPONENTS_DESCRIPTION_INFO "Select a component to see its description."
  !endif
!endif

!ifdef MUI_DIRECTORYPAGE
  ${LangFileString} MUI_TEXT_DIRECTORY_TITLE "شوێنی دامەزراندن"
  ${LangFileString} MUI_TEXT_DIRECTORY_SUBTITLE "ئەو بوخچەیە هەڵبژێرە کە $(^NameDA)ی تێدا دادەمەزرێت."
!endif

!ifdef MUI_UNDIRECTORYPAGE
  ${LangFileString} MUI_UNTEXT_DIRECTORY_TITLE "شوێنی لابردن"
  ${LangFileString} MUI_UNTEXT_DIRECTORY_SUBTITLE "ئەو بوخچەیە هەڵبژێرە کە $(^NameDA)ی لێ لادەبرێت."
!endif

!ifdef MUI_INSTFILESPAGE
  ${LangFileString} MUI_TEXT_INSTALLING_TITLE "دامەزراندن"
  ${LangFileString} MUI_TEXT_INSTALLING_SUBTITLE "تکایە چاوەڕێ بکە تا $(^NameDA) دادەمەزرێت."
  ${LangFileString} MUI_TEXT_FINISH_TITLE "دامەزراندن تەواو بوو"
  ${LangFileString} MUI_TEXT_FINISH_SUBTITLE "دامەزراندن بە سەرکەوتوویی تەواو بوو."
  ${LangFileString} MUI_TEXT_ABORT_TITLE "دامەزراندن ڕاگیرا"
  ${LangFileString} MUI_TEXT_ABORT_SUBTITLE "دامەزراندن بە سەرکەوتوویی تەواو نەبوو."
!endif

!ifdef MUI_UNINSTFILESPAGE
  ${LangFileString} MUI_UNTEXT_UNINSTALLING_TITLE "لابردن"
  ${LangFileString} MUI_UNTEXT_UNINSTALLING_SUBTITLE "تکایە چاوەڕێ بکە تا $(^NameDA) لادەبرێت."
  ${LangFileString} MUI_UNTEXT_FINISH_TITLE "لابردن تەواو بوو"
  ${LangFileString} MUI_UNTEXT_FINISH_SUBTITLE "لابردن بە سەرکەوتوویی تەواو بوو."
  ${LangFileString} MUI_UNTEXT_ABORT_TITLE "لابردن ڕاگیرا"
  ${LangFileString} MUI_UNTEXT_ABORT_SUBTITLE "لابردن بە سەرکەوتوویی تەواو نەبوو."
!endif

!ifdef MUI_FINISHPAGE
  ${LangFileString} MUI_TEXT_FINISH_INFO_TITLE "$(^NameDA) دامەزرا"
  ${LangFileString} MUI_TEXT_FINISH_INFO_TEXT "$(^NameDA) لەسەر ئەم کۆمپیوتەرە دامەزرا.$\r$\n$\r$\nبۆ داخستنی ئەم پەنجەرەیە «تەواو» دابگرە."
  ${LangFileString} MUI_TEXT_FINISH_INFO_REBOOT "Your computer must be restarted in order to complete the installation of $(^NameDA). Do you want to reboot now?"
!endif

!ifdef MUI_UNFINISHPAGE
  ${LangFileString} MUI_UNTEXT_FINISH_INFO_TITLE "$(^NameDA) لابرا"
  ${LangFileString} MUI_UNTEXT_FINISH_INFO_TEXT "$(^NameDA) لەم کۆمپیوتەرە لابرا.$\r$\n$\r$\nبۆ داخستنی ئەم پەنجەرەیە «تەواو» دابگرە."
  ${LangFileString} MUI_UNTEXT_FINISH_INFO_REBOOT "Your computer must be restarted in order to complete the uninstallation of $(^NameDA). Do you want to reboot now?"
!endif

!ifdef MUI_FINISHPAGE | MUI_UNFINISHPAGE
  ${LangFileString} MUI_TEXT_FINISH_REBOOTNOW "Reboot now"
  ${LangFileString} MUI_TEXT_FINISH_REBOOTLATER "I want to manually reboot later"
  ${LangFileString} MUI_TEXT_FINISH_RUN "&ئێستا $(^NameDA) بکەرەوە"
  ${LangFileString} MUI_TEXT_FINISH_SHOWREADME "&Show Readme"
  ${LangFileString} MUI_BUTTONTEXT_FINISH "&تەواو"  
!endif

!ifdef MUI_STARTMENUPAGE
  ${LangFileString} MUI_TEXT_STARTMENU_TITLE "Choose Start Menu Folder"
  ${LangFileString} MUI_TEXT_STARTMENU_SUBTITLE "Choose a Start Menu folder for the $(^NameDA) shortcuts."
  ${LangFileString} MUI_INNERTEXT_STARTMENU_TOP "Select the Start Menu folder in which you would like to create the program's shortcuts. You can also enter a name to create a new folder."
  ${LangFileString} MUI_INNERTEXT_STARTMENU_CHECKBOX "Do not create shortcuts"
!endif

!ifdef MUI_UNCONFIRMPAGE
  ${LangFileString} MUI_UNTEXT_CONFIRM_TITLE "لابردنی $(^NameDA)"
  ${LangFileString} MUI_UNTEXT_CONFIRM_SUBTITLE "$(^NameDA) لەم کۆمپیوتەرە لادەبرێت."
!endif

!ifdef MUI_ABORTWARNING
  ${LangFileString} MUI_TEXT_ABORTWARNING "دڵنیایت دەتەوێت دامەزراندنی $(^Name) ڕابگریت؟"
!endif

!ifdef MUI_UNABORTWARNING
  ${LangFileString} MUI_UNTEXT_ABORTWARNING "دڵنیایت دەتەوێت لابردنی $(^Name) ڕابگریت؟"
!endif

!ifdef MULTIUSER_INSTALLMODEPAGE
  ${LangFileString} MULTIUSER_TEXT_INSTALLMODE_TITLE "Choose Users"
  ${LangFileString} MULTIUSER_TEXT_INSTALLMODE_SUBTITLE "Choose for which users you want to install $(^NameDA)."
  ${LangFileString} MULTIUSER_INNERTEXT_INSTALLMODE_TOP "Select whether you want to install $(^NameDA) only for yourself or for all users of this computer. $(^ClickNext)"
  ${LangFileString} MULTIUSER_INNERTEXT_INSTALLMODE_ALLUSERS "Install for anyone using this computer"
  ${LangFileString} MULTIUSER_INNERTEXT_INSTALLMODE_CURRENTUSER "Install just for me"
!endif
