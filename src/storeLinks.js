// Uygulamayı paylaş / puanla — Google Play bağlantısı public/config.js → YS_STORE_URL
export const storeUrl = () => (typeof window !== 'undefined' && window.YS_STORE_URL) || 'https://play.google.com/store/apps/details?id=com.yusufshow.app'

// Dönüş: 'shared' | 'copied' | 'cancelled' | 'manual' (manual: kopyalanamadı, bağlantı gösterilmeli)
export async function shareApp() {
  const url = storeUrl()
  const text = 'Yusuf Show — arkadaşlarla telefonlardan oynanan komedi kart oyunu'
  if (navigator.share) {
    try { await navigator.share({ title: 'Yusuf Show', text, url }); return 'shared' }
    catch (e) { if (e && e.name === 'AbortError') return 'cancelled' }
  }
  try { await navigator.clipboard.writeText(url); return 'copied' } catch { return 'manual' }
}

export function rateApp() { window.open(storeUrl(), '_blank', 'noopener') }
