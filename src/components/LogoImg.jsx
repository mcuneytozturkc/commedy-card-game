import { getContent } from '../content.js'

// Brandfetch Logo API (yazısız marka simgesi). Client ID public/config.js'ten okunur.
// Önce type=symbol, yoksa type=icon denenir. fallback/404: kayıt yoksa Brandfetch'in yer tutucu
// logosu yerine 404 döner, böylece bulunamayan markalar oyundan elenebilir.
export function brandfetchId() {
  return (typeof window !== 'undefined' && window.YS_BRANDFETCH_CLIENT_ID) || ''
}

export const LOGO_TYPES = ['symbol', 'icon']

export function logoUrl(domain, type = 'symbol') {
  return `https://cdn.brandfetch.io/domain/${domain}/w/400/h/400/fallback/404/type/${type}?c=${encodeURIComponent(brandfetchId())}`
}

function tryLoad(url, timeoutMs) {
  return new Promise(resolve => {
    const im = new Image()
    const t = setTimeout(() => resolve(false), timeoutMs)
    im.onload  = () => { clearTimeout(t); resolve(true) }
    im.onerror = () => { clearTimeout(t); resolve(false) }
    im.src = url
  })
}

const CACHE_KEY = 'ys_logo_types'
function readCache() { try { return JSON.parse(sessionStorage.getItem(CACHE_KEY) || '{}') } catch { return {} } }
function writeCache(c) { try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(c)) } catch { /* yoksay */ } }

// Her markanın yüklenen ilk türünü bulur (symbol → icon); hiçbiri yoksa null. Sonuç oturum boyunca hatırlanır.
export async function resolveLogo(l, timeoutMs = 10000) {
  if (l.img) return { ...l, type: 'symbol' }   // admin'den yüklenen görsel: ağ gerekmez, net görsel sayılır
  const cache = readCache()
  if (cache[l.domain] === 'none') return null
  if (cache[l.domain]) return { ...l, type: cache[l.domain] }
  for (const type of LOGO_TYPES) {
    if (await tryLoad(logoUrl(l.domain, type), timeoutMs)) {
      const c = readCache(); c[l.domain] = type; writeCache(c)
      return { ...l, type }
    }
  }
  const c = readCache(); c[l.domain] = 'none'; writeCache(c)
  return null
}

// Seviye: adminde atanan `level` (kolay/orta/zor). Seviyesi atanmamış eski kayıtlar için eski kural yedek:
// büyük marka + symbol → kolay, büyük marka + icon → orta, küçük marka → zor.
export function tierOf(l) {
  if (l.level) return l.level
  if (l.big) return l.type === 'symbol' ? 'kolay' : 'orta'
  return 'zor'
}

// `logos` düz listedir. Seçilen seviye (ve varsa kategori) için, gerçekten yüklenen n markayı bulur.
export async function pickForTier(logos, tier, n = 25, cat = '') {
  const pool = logos
    .filter(l => (!cat || l.cat === cat) && (tier === 'hepsi' || (l.level ? l.level === tier : (tier === 'zor' ? !l.big : !!l.big))))
    .sort(() => Math.random() - 0.5)
  const found = []
  for (let i = 0; i < pool.length && found.length < n; i += 30) {
    const res = await Promise.all(pool.slice(i, i + 30).map(l => resolveLogo(l)))
    for (const r of res) if (r && (tier === 'hepsi' || tierOf(r) === tier)) found.push(r)
  }
  return found.slice(0, n)
}
// Kategori ve seviyeye uyan kayıt sayısı (yüklenebilirlik denetlenmeden; ekranda "kaç soru var" bilgisi için)
export function countLogos(logos, tier, cat = '') {
  return logos.filter(l => (!cat || l.cat === cat) && (tier === 'hepsi' || (l.level ? l.level === tier : (tier === 'zor' ? !l.big : !!l.big)))).length
}

// Oturum verisinde (Firebase) görsel taşınmaz; sunucu ekranı yüklenen görseli içerikten ad + alan adıyla bulur.
export function customImg(l) {
  if (!l) return ''
  if (l.img) return l.img
  const hit = (getContent().logos || []).find(x => x.img && x.name === l.name && (x.domain || '') === (l.domain || ''))
  return hit ? hit.img : ''
}

export default function LogoImg({ logo }) {
  if (!logo) return null
  const custom = customImg(logo)
  return <img src={custom || logoUrl(logo.domain, logo.type || 'symbol')} alt="logo" />
}
