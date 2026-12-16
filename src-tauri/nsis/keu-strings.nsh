; KEU setup texts in Kurdish (Sorani) and English. Used by keu-pages.nsh and keu-ui.nsh.
!macro KEU_STRING name ku en
  LangString ${name} ${LANG_SORANI} "${ku}"
  LangString ${name} ${LANG_ENGLISH} "${en}"
!macroend

; Side panel
!insertmacro KEU_STRING keuVersion "وەشانی ${VERSION}" "Version ${VERSION}"
!insertmacro KEU_STRING keuStWelcome "بەخێربێیت" "Welcome"
!insertmacro KEU_STRING keuStLocation "شوێنی دامەزراندن" "Location"
!insertmacro KEU_STRING keuStInstalling "دامەزراندن" "Installing"
!insertmacro KEU_STRING keuStDone "تەواو" "Done"
!insertmacro KEU_STRING keuStChoose "هەڵبژاردن" "Choose"
!insertmacro KEU_STRING keuStWorking "جێبەجێکردن" "Working"
!insertmacro KEU_STRING keuStUpdate "نوێکردنەوە" "Update"
!insertmacro KEU_STRING keuStConfirm "دڵنیابوونەوە" "Confirm"
!insertmacro KEU_STRING keuStRemoving "سڕینەوە" "Removing"

; Buttons
!insertmacro KEU_STRING keuNextBtn "دواتر" "Next >"
!insertmacro KEU_STRING keuInstallBtn "دامەزراندن" "Install"
!insertmacro KEU_STRING keuUpdateBtn "نوێکردنەوە" "Update"
!insertmacro KEU_STRING keuUninstallBtn "سڕینەوە" "Uninstall"
!insertmacro KEU_STRING keuCloseBtn "داخستن" "Close"
!insertmacro KEU_STRING keuFinishBtn "تەواو" "Finish"

; Welcome
!insertmacro KEU_STRING keuWelcomeTitle "بەخێربێیت بۆ KEU" "Welcome to KEU"
!insertmacro KEU_STRING keuWelcomeSub "بەرنامەی کارمەندانی یەکێتی" "The Union staff app"
!insertmacro KEU_STRING keuWelcomeText "ئەم ڕێبەرە KEU لەسەر ئەم کۆمپیوتەرە دادەمەزرێنێت. بەرنامەکە بۆ بەڕێوەبردنی ئەندازیاران، نووسینگەکان، پڕۆژەکانی سەرپەرشتی و پارەدانەکانە." "This wizard installs KEU on this computer. KEU is used to manage engineers, bureaus, supervision projects and payments."
!insertmacro KEU_STRING keuWelcomeText2 "پێویستی بە مافی بەڕێوەبەری ویندۆز نییە. بۆ بەردەوامبوون «دواتر» دابگرە." "No Windows admin rights are needed. Click Next to continue."
!insertmacro KEU_STRING keuLanguage "زمان:" "Language:"

; Already installed
!insertmacro KEU_STRING keuMaintTitle "KEU پێشتر دامەزراوە" "KEU is already installed"
!insertmacro KEU_STRING keuMaintText "وەشانی $ExistingVersion لەسەر ئەم کۆمپیوتەرەیە. دەتەوێت چی بکەیت؟" "Version $ExistingVersion is on this computer. What would you like to do?"
!insertmacro KEU_STRING keuRepair "چاککردنەوە" "Repair"
!insertmacro KEU_STRING keuRepairDesc "پەڕگەکانی بەرنامە دووبارە دادەمەزرێنرێنەوە. ڕێکخستن و چوونەژوورەوەکەت دەمێنن." "Installs the program files again. Your settings and sign-in are kept."
!insertmacro KEU_STRING keuUninstall "سڕینەوە" "Uninstall"
!insertmacro KEU_STRING keuUninstallDesc "KEU لەم کۆمپیوتەرە لادەبرێت." "Removes KEU from this computer."
!insertmacro KEU_STRING keuUpdTitle "نوێکردنەوەی KEU" "Update KEU"
!insertmacro KEU_STRING keuUpdText "وەشانێکی کۆنتری KEU لەسەر ئەم کۆمپیوتەرەیە و نوێ دەکرێتەوە. ڕێکخستن و چوونەژوورەوەکەت دەمێنن." "An older version of KEU is on this computer and will be updated. Your settings and sign-in are kept."
!insertmacro KEU_STRING keuUpdNote "ئەگەر KEU کراوەیە، پێش نوێکردنەوە دادەخرێت." "If KEU is open, it will be closed before updating."
!insertmacro KEU_STRING keuNewerTitle "وەشانێکی نوێتر دامەزراوە" "A newer version is installed"
!insertmacro KEU_STRING keuNewerText "KEU $ExistingVersion لەسەر ئەم کۆمپیوتەرەیە، کە لە وەشانی ئەم دامەزرێنەرە (${VERSION}) نوێترە. پێویست بە هیچ کارێک نییە." "KEU $ExistingVersion is on this computer, which is newer than this setup (${VERSION}). Nothing needs to be done."

; Install location
!insertmacro KEU_STRING keuLocTitle "شوێنی دامەزراندن" "Install location"
!insertmacro KEU_STRING keuLocText "KEU لەم بوخچەیەدا دادەمەزرێت. ئەگەر دڵنیا نیت، وەک خۆی بیهێڵەرەوە." "KEU will be installed in this folder. If you are not sure, leave it as it is."
!insertmacro KEU_STRING keuChange "گۆڕین..." "Change..."
!insertmacro KEU_STRING keuChooseFolder "بوخچەیەک بۆ دامەزراندنی KEU هەڵبژێرە" "Choose a folder to install KEU in"
!insertmacro KEU_STRING keuSpaceNeeded "شوێنی پێویست:" "Space needed:"
!insertmacro KEU_STRING keuSpaceFree "بەردەست:" "Available:"
!insertmacro KEU_STRING keuDesktop "کورتەڕێ لەسەر دێسکتۆپ دروست بکە" "Create a desktop shortcut"

; Installing
!insertmacro KEU_STRING keuInstallingTitle "KEU دادەمەزرێت" "Installing KEU"
!insertmacro KEU_STRING keuUpdatingTitle "KEU نوێ دەکرێتەوە" "Updating KEU"
!insertmacro KEU_STRING keuRepairingTitle "KEU چاک دەکرێتەوە" "Repairing KEU"
!insertmacro KEU_STRING keuRemovingTitle "KEU دەسڕدرێتەوە" "Removing KEU"
!insertmacro KEU_STRING keuWait "تکایە چاوەڕێ بکە، تەنها چەند چرکەیەک دەخایەنێت." "Please wait, this only takes a few seconds."
!insertmacro KEU_STRING keuCopying "کۆپیکردنی پەڕگەکان..." "Copying files..."
!insertmacro KEU_STRING keuRemovingFiles "سڕینەوەی پەڕگەکان..." "Removing files..."

; Finished
!insertmacro KEU_STRING keuDoneTitle "دامەزراندن تەواو بوو" "Setup is complete"
!insertmacro KEU_STRING keuDoneText "KEU ${VERSION} ئامادەیە. بە ئیمەیڵ و وشەی نهێنیی خۆت بچۆ ژوورەوە." "KEU ${VERSION} is ready. Sign in with your email and password."
!insertmacro KEU_STRING keuUpdatedTitle "نوێکردنەوە تەواو بوو" "Update complete"
!insertmacro KEU_STRING keuUpdatedText "KEU بۆ وەشانی ${VERSION} نوێ کرایەوە." "KEU was updated to version ${VERSION}."
!insertmacro KEU_STRING keuRepairedTitle "چاککردنەوە تەواو بوو" "Repair complete"
!insertmacro KEU_STRING keuRepairedText "پەڕگەکانی KEU ${VERSION} دووبارە دامەزرانەوە." "The KEU ${VERSION} program files were installed again."
!insertmacro KEU_STRING keuOpenNow "ئێستا KEU بکەرەوە" "Open KEU now"

; Uninstall
!insertmacro KEU_STRING keuUnTitle "سڕینەوەی KEU" "Uninstall KEU"
!insertmacro KEU_STRING keuUnText "KEU ${VERSION} لەم کۆمپیوتەرە لادەبرێت. داتاکانی یەکێتی لەسەر سێرڤەرن و هیچیان ناسڕێنەوە." "KEU ${VERSION} will be removed from this computer. The Union data is on the server and nothing there is deleted."
!insertmacro KEU_STRING keuUnData "ڕێکخستن و زانیاریی KEU ـی ئەم کۆمپیوتەرەش بسڕەوە" "Also delete this computer's KEU settings and data"
!insertmacro KEU_STRING keuRemovedTitle "KEU سڕایەوە" "KEU was removed"
!insertmacro KEU_STRING keuRemovedText "KEU لەم کۆمپیوتەرە لابرا. داتاکانی یەکێتی لەسەر سێرڤەرن و هیچیان نەسڕاونەتەوە." "KEU was removed from this computer. The Union data is on the server and nothing there was deleted."
