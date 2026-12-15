@echo off
echo 1/4 Bagimliliklar kuruluyor...
call npm install
if not exist "android" (
  echo 2/4 Android projesi ekleniyor...
  call npx cap add android
)
echo 3/4 Web dosyalari Android projesine esitleniyor...
call npx cap sync android
echo 4/4 Debug APK derleniyor...
cd android
call gradlew.bat assembleDebug
echo.
echo APK HAZIR: android\app\build\outputs\apk\debug\app-debug.apk
pause
