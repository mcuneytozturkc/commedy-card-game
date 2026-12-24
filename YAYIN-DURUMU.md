# Yusuf Show — Yayın Durumu

> Canlı ortamın tek doğru kaynağı. **Her deploy'dan sonra güncelle.**
> İşaretler: ✅ doğrulandı · ❓ doğrulanmadı

**Son güncelleme:** 2026-12-12

## Özet

| | |
|---|---|
| Web | https://commedy-card-game.onrender.com — Render (ücretsiz katman; boşta uyuyabilir ❓) |
| Çok oyunculu | Firebase Realtime Database (Logo Bilmece oturumları) |
| Android | Paket `com.yusufshow.app` ✅ · Google Play'de **herkese açık yayında** ✅ ([mağaza sayfası](https://play.google.com/store/apps/details?id=com.yusufshow.app), 2026-12-12) · Üretimde `3` / `1.0.2`, 1 ülke ✅ · `build.gradle`: `4` / `1.0.3` (üretimde değil) · Android TV onayı ❓ |
| Yayın dalı | `main` (Render push'ta deploy eder ❓) |

## Plan (karar verildi)

Üretim yayını gerçekleşti; sıradaki adım taşıma: Railway'e taşı → kendi alan adı → `public/config.js` içindeki `window.YS_PUBLIC_BASE_URL`'yi yeni adrese çevir → bu değişiklik **ilk üretim güncellemesiyle** (yeni APK) birlikte çıksın. Telefonlar QR ile bu adrese bağlandığı için adres değişikliği APK'yı da etkiler.

## Notlar

- `public/config.js`: `YS_PUBLIC_BASE_URL` (QR'ların açtığı adres, sonu `/` ile biter) ve `YS_BRANDFETCH_CLIENT_ID` (tarayıcıda kullanılmak üzere tasarlanmış, gizli değil).
- Android derleme: `npm run sync:android` (build + `cap copy` + admin sayfasını APK'dan çıkarma). Android TV (leanback) için yapılandırılmış.
- `android/app/release/` (AAB/APK) ve keystore dosyaları git dışında tutulmalı (`.gitignore` 2026-11-23'te güncellendi).

## Açık konular

- [x] Kapalı test → üretim yayını (Play Console gönderim 5: 6 Aralık 2026 gönderildi, 12 Aralık 14:23 yayınlandı).
- [ ] `YS_STORE_LIVE = true` yap ve siteyi yeniden yayınla (aşağıda).
- [ ] `android/app/build.gradle` ve `.gitignore` değişikliklerini commit et.
- [ ] Android TV: form faktörü eklendi, görseller yüklendi (`design/play-tv/`), Üretim kanalı artık Android TV'yi kapsıyor (3 / 1.0.2) ✅ (2026-12-12). Değişiklikler 2026-12-12'de incelemeye gönderildi. Kalan: TV inceleme onayını ve TV'deki Play Store'da görünmesini doğrula.
- [ ] Railway + alan adı taşıması (yukarıdaki plan).

## Play'de herkese açık yayına girince
- `public/config.js` içinde `window.YS_STORE_LIVE = true` yap, siteyi (Render) yeniden yayınla. Telefon sayfasındaki (play.html) "Uygulamayı paylaş / Puanla" satırı o zaman görünür.
- Uygulama içindeki (React) "Nasıl oynanır" penceresinde aynı düğmeler her zaman görünür; Play bağlantısı `YS_STORE_URL`.

## 1.1.0 (versionCode 5) — hazırlık (2026-12-24)
- Yeni: Pasaparola (Playlist tarzı), Logo Bilmece'de logonun kendi puanı/süresi + otomatik değerlendirme + Karışık seviye, Ülke Bilmece, sayısal en yakın cevap, oyuncu sınırı kaldırıldı, TV D-pad.
- Güvenlik: satır içi onclick XSS düzeltmesi (jsq), bağımlılık yama güncellemeleri, `database.rules.json` sıkılaştırıldı (Firebase konsolunda YAYINLANMALI).
- Adımlar: `git push origin HEAD` → `npm run sync:android` → Android Studio'da Signed AAB → Play Console (Üretim) → yayın notları.
