#!/usr/bin/env bash
set -e
echo "1/4 Bağımlılıklar kuruluyor..."
npm install
if [ ! -d "android" ]; then
  echo "2/4 Android projesi ekleniyor..."
  npx cap add android
fi
echo "3/4 Web dosyaları Android projesine eşitleniyor..."
npx cap sync android
echo "4/4 Debug APK derleniyor..."
cd android
./gradlew assembleDebug
echo ""
echo "APK HAZIR: android/app/build/outputs/apk/debug/app-debug.apk"
