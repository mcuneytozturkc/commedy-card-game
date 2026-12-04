# Yusuf Show — Yayın Durumu

> Canlı ortamın tek doğru kaynağı. **Her deploy'dan sonra güncelle.**
> İşaretler: ✅ doğrulandı · ❓ doğrulanmadı

**Son güncelleme:** 2026-11-23

## Özet

| | |
|---|---|
| Web | https://commedy-card-game.onrender.com — Render (ücretsiz katman; boşta uyuyabilir ❓) |
| Çok oyunculu | Firebase Realtime Database (Logo Bilmece oturumları) |
| Android | Paket `com.yusufshow.app` ✅ · `versionCode 1` / `1.0` · Google Play **kapalı test** |
| Yayın dalı | `main` (Render push'ta deploy eder ❓) |

## Plan (karar verildi)

Kapalı test bitip üretim erişimi alınana kadar **Render'da kalıyor**. Sonra: Railway'e taşı → kendi alan adı → `public/config.js` içindeki `window.YS_PUBLIC_BASE_URL`'yi yeni adrese çevir → bu değişiklik **ilk üretim güncellemesiyle** (yeni APK) birlikte çıksın. Telefonlar QR ile bu adrese bağlandığı için adres değişikliği APK'yı da etkiler.

## Notlar

- `public/config.js`: `YS_PUBLIC_BASE_URL` (QR'ların açtığı adres, sonu `/` ile biter) ve `YS_BRANDFETCH_CLIENT_ID` (tarayıcıda kullanılmak üzere tasarlanmış, gizli değil).
- Android derleme: `npm run sync:android` (build + `cap copy` + admin sayfasını APK'dan çıkarma). Android TV (leanback) için yapılandırılmış.
- `android/app/release/` (AAB/APK) ve keystore dosyaları git dışında tutulmalı (`.gitignore` 2026-11-23'te güncellendi).

## Açık konular

- [ ] Kapalı test → üretim erişimi.
- [ ] Railway + alan adı taşıması (yukarıdaki plan).

## Play'de herkese açık yayına girince
- `public/config.js` içinde `window.YS_STORE_LIVE = true` yap, siteyi (Render) yeniden yayınla. Telefon sayfasındaki (play.html) "Uygulamayı paylaş / Puanla" satırı o zaman görünür.
- Uygulama içindeki (React) "Nasıl oynanır" penceresinde aynı düğmeler her zaman görünür; Play bağlantısı `YS_STORE_URL`.
