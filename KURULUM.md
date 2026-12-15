# Dil Hikâye (EN / DE) — Android Kurulum ve APK Rehberi

## Yol 1: En Hızlı Kurulum (APK Derlemeden Android'e Uygulama Gibi Kur)
1. `www/` klasörünü Netlify Drop (`app.netlify.com/drop`) veya GitHub Pages'e sürükleyip bırakın.
2. Oluşan HTTPS linkini Android telefonunuzda **Chrome** ile açın.
3. Sağ üst menüden **"Uygulamayı yükle"** (veya "Ana ekrana ekle") seçeneğine dokunun.
4. Uygulama telefonunuza tam ekran, ikonlu ve çevrimdışı çalışan gerçek bir uygulama gibi kurulur.

## Yol 2: Kod Yazmadan Hazır APK İndirmek (PWABuilder)
1. Yukarıdaki gibi `www/` klasörünü ücretsiz bir HTTPS linkine yükleyin.
2. `https://www.pwabuilder.com` adresine girip linkinizi yapıştırın.
3. **Package for Stores → Android** seçeneğiyle doğrudan imzalı `.apk` / `.aab` paketinizi indirin.

## Yol 3: Bilgisayarda Tek Komutla Yerel APK Derlemek (Capacitor)
Bilgisayarınızda **Node.js** ve **Android Studio (Android SDK + JDK 17)** kuruluysa:
- **Windows:** `build-apk.bat` dosyasına çift tıklayın.
- **macOS / Linux:** `chmod +x build-apk.sh && ./build-apk.sh`

Derleme bittiğinde APK dosyanız burada oluşur:
`android/app/build/outputs/apk/debug/app-debug.apk`
