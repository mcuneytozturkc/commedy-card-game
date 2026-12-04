// Yusuf Show — tek ayar dosyası (React ana sayfa + tv/play/submit/admin sayfaları burayı okur).
// Siteyi internete yayınladığında adresi buraya yaz (sonu "/" ile biter), örn:
//   window.YS_PUBLIC_BASE_URL = 'https://commedy-card-game.onrender.com/';
// Telefonlar QR kodla bu adrese bağlanır. Android TV uygulamasında (localhost) mutlaka doldurulmalı.
window.YS_PUBLIC_BASE_URL = 'https://commedy-card-game.onrender.com/';

// Logo Bilmece için Brandfetch Logo API Client ID (developers.brandfetch.com/register).
// Boş bırakılırsa yerel logolar (public/logos) kullanılır. Bu ID tarayıcıda kullanılmak için tasarlanmıştır.
window.YS_BRANDFETCH_CLIENT_ID = '1idhzkucwaMpx3ahCdx';

// Google Play mağaza sayfası (paylaş / puanla düğmeleri bunu kullanır).
window.YS_STORE_URL = 'https://play.google.com/store/apps/details?id=com.yusufshow.app';
// Uygulama Play'de HERKESE AÇIK yayına girince true yap ve siteyi yeniden yayınla.
// false iken web sayfasındaki (play.html) paylaş/puanla düğmeleri gizli kalır (bağlantı henüz açılmaz).
window.YS_STORE_LIVE = false;
