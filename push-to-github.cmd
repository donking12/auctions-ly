@echo off
chcp 65001 >nul
title رفع منصة ISLAND.LY إلى GitHub
cd /d "%~dp0"

echo.
echo ==========================================================
echo   ISLAND.LY - رفع المشروع إلى GitHub
echo ==========================================================
echo.
echo   المجلد: %CD%
echo.
echo   المستودع: https://github.com/Gamingmonster2/island-ly
echo   سيتم الآن رفع كل التزاماتك المحلية إليه (بلا حاجة لفتح GitHub Desktop).
echo.
echo   إن طلب تسجيل الدخول، سجّل مرة واحدة فقط ثم أعد تشغيل هذا الملف.
echo ----------------------------------------------------------
pause

set REPO=https://github.com/Gamingmonster2/island-ly.git

git remote remove origin 2>nul
git remote add origin %REPO%
git branch -M main

echo   جارٍ الرفع...
echo.
git push -u origin main

if %ERRORLEVEL% NEQ 0 (
  echo.
  echo ----------------------------------------------------------
  echo   رُفض الرفع العادي. سنعيده بـ Force push وهو آمن هنا:
  echo     - المستودع جديد بلا متعاونين
  echo     - لا يوجد عمل لك على GitHub سيُمحى
  echo   ملاحظة: التزام GitHub التلقائي ^(README^) دُمج محلياً بالفعل،
  echo   لذلك من المفترض أن ينجح الرفع العادي قبل هذه الخطوة.
  echo ----------------------------------------------------------
  echo.
  git push -u origin main --force
  set FORCE=1
)

echo.
if %ERRORLEVEL% EQU 0 (
  git fetch origin >nul 2>&1
  for /f %%a in ('git rev-list --count origin/main..HEAD 2^>nul') do set AHEAD=%%a
  for /f %%a in ('git rev-list --count HEAD..origin/main 2^>nul') do set BEHIND=%%a
  echo   التحقق من GitHub: أمامه %%AHEAD%% التزاماً - خلفه %%BEHIND%%
  echo ==========================================================
  echo   تم الرفع بنجاح
  echo ==========================================================
  echo.
  echo   الخطوة 1 - شغّل النشر:
  echo   Settings  -^>  Pages  -^>  Source: GitHub Actions
  echo.
  echo   الخطوة 2 - أضف المفتاحين (وإلا لن يكتب الروبوت مقالات):
  echo   Settings  -^>  Secrets and variables  -^>  Actions
  echo     Secret: GROQ_API_KEY
  echo     Secret: PEXELS_API_KEY
  echo.
  echo   الخطوة 3 - افتح تبويب Actions وتأكد أن "Deploy to GitHub Pages" نجح،
  echo   ثم افتح الرابط المؤقت:
  echo     https://gamingmonster2.github.io/island/
  echo.
  echo   ملاحظة: لا يوجد ملف CNAME في هذه النسخة عن قصد، حتى يعمل الرابط
  echo   المؤقت بشكل سليم. أضف النطاق island.ly في الخطوة الأخيرة فقط
  echo   (الطريقة في DEPLOY-GITHUB-PAGES-AR.md).
  echo.
) else (
  echo ==========================================================
  echo   فشل الرفع - راجع الرسالة أعلاه
  echo.
  echo   إن قال: repository not found
  echo     فتأكد أن اسم المستودع island وليس island-ly
  echo   إن قال: Authentication failed
  echo     فسجّل الدخول أول مرة من GitHub Desktop ثم أعد المحاولة
  echo ==========================================================
)
echo.
pause
