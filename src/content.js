// Oyun içeriği (kartlar, Ok mu Nok mu soruları/sonuç metinleri, logo markaları): Firebase `content/` yolundan okunur.
// Admin sayfasından değiştirilir → uygulamayı güncellemeye gerek kalmaz. Okunamazsa (internet yok, kural yayınlanmamış,
// boş) önce son önbellek, o da yoksa uygulamaya gömülü yedek liste kullanılır.
import { ref, get } from 'firebase/database'
import { db } from './firebase.js'
import { OKNOK_QUESTIONS, TOXICITY } from './data/oknok.js'
import { LQ_LOGOS } from './data/logos.js'
import { GAMES } from './data/games.js'
import { TRUE_FALSE, EMOJI_COUNTRY } from './data/quiz.js'

const CACHE_KEY = 'ys_content_v1'
// Eski veri iki ayrı listeydi (büyük / küçük markalar); artık tek listedir. Eski kayıtlarda `level` yoksa
// `big` bayrağı eski seviye kuralının yedeği olarak kalır (LogoImg.tierOf).
function flattenLogos(l) {
  return [...(l?.big || []).map(x => ({ ...x, big: true })), ...(l?.small || []).map(x => ({ ...x, big: false }))]
}
const LEVELS = ['kolay', 'orta', 'zor']
// Pasaparola harfleri (Türk alfabesi, 29 harf)
export const PASA_LETTERS = 'A B C Ç D E F G Ğ H I İ J K L M N O Ö P R S Ş T U Ü V Y Z'.split(' ')
const fallback = {
  comedy: GAMES.comedy.cards,
  oknokQuestions: OKNOK_QUESTIONS,
  toxicity: TOXICITY,
  logos: flattenLogos(LQ_LOGOS),   // tek liste: { name, domain, img?, level?, cat?, big? }
  logoCats: [],
  flags: [],       // Ülke Bilmece · Bayrak: yalnızca admin'den yüklenenler (yerleşik bayraklar data/quiz.js'te)
  tf: TRUE_FALSE,
  emoji: EMOJI_COUNTRY,
  pasa: [],        // Pasaparola soruları: yalnızca admin panelinden eklenir
  pasaCats: [],
  clues: [],       // 2 İpucu 1 Bilgi: yalnızca admin panelinden eklenir
  clueCats: [],
}

const toList = (o) => (o ? Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v) : [])

// Firebase'den gelen ham veriyi uygulamanın kullandığı biçime çevirir; boş/bozuk bölümler atlanır (yedek kullanılır)
function normalize(raw) {
  const out = {}
  const comedy = toList(raw?.comedy).filter(c => c && typeof c.text === 'string' && c.text.trim())
  if (comedy.length) out.comedy = comedy.map(c => ({ text: c.text, category: c.category || '✨ Genel', type: c.type || 'verbal' }))
  const qs = toList(raw?.oknok?.questions).filter(q => typeof q === 'string' && q.trim())
  if (qs.length) out.oknokQuestions = qs
  const tox = toList(raw?.oknok?.toxicity).filter(t => t && typeof t.max === 'number' && t.title).sort((a, b) => a.max - b.max)
  if (tox.length) out.toxicity = tox
  const okLogo = l => l && l.name && (l.domain || l.img)   // img: admin'den yüklenen görsel (data URL)
  // Logolar: `all` (admin'den eklenen, seviyeli) + eski `big` / `small` kayıtları tek listede
  const logos = []
  for (const sub of ['all', 'big', 'small']) {
    toList(raw?.logos?.[sub]).filter(okLogo).forEach(l => logos.push({
      ...l, level: LEVELS.includes(l.level) ? l.level : undefined, cat: l.cat ? String(l.cat) : '',
      big: sub === 'big' ? true : sub === 'small' ? false : undefined,
    }))
  }
  if (logos.length) out.logos = logos
  out.logoCats = [...new Set([...toList(raw?.quiz?.logoCats).map(c => c && c.name).filter(Boolean), ...(out.logos || []).map(l => l.cat).filter(Boolean)])]
  // Playlist soruları: gömülü liste + admin panelinden eklenenler (admin eklediğini gömülünün üstüne ekler)
  const optNum = (v, lo, hi) => (typeof v === 'number' && v >= lo && v <= hi ? v : undefined)
  const tf = toList(raw?.quiz?.tf).filter(q => q && typeof q.text === 'string' && q.text.trim() && (q.answer === 'doğru' || q.answer === 'yanlış' || typeof q.answer === 'boolean'))
    .map(q => ({ text: q.text, answer: q.answer === true || q.answer === 'doğru', points: optNum(q.points, 1, 100), duration: optNum(q.duration, 5, 300) }))
  if (tf.length) out.tf = [...fallback.tf, ...tf]
  const emo = toList(raw?.quiz?.emoji).filter(q => q && q.emoji && q.answer)
    .map(q => ({ emoji: String(q.emoji), answer: String(q.answer), alts: String(q.alts || '').split(',').map(x => x.trim()).filter(Boolean), points: optNum(q.points, 1, 100), duration: optNum(q.duration, 5, 300) }))
  if (emo.length) out.emoji = [...fallback.emoji, ...emo]
  out.pasa = toList(raw?.quiz?.pasa).filter(q => q && PASA_LETTERS.includes(q.letter) && q.q && q.answer)
    .map(q => ({ letter: q.letter, type: q.type === 'içerir' ? 'içerir' : 'başlar', q: String(q.q), answer: String(q.answer), cat: q.cat ? String(q.cat) : '', alts: String(q.alts || '').split(',').map(x => x.trim()).filter(Boolean), points: optNum(q.points, 1, 100), duration: optNum(q.duration, 5, 300) }))
  out.pasaCats = [...new Set([...toList(raw?.quiz?.pasaCats).map(c => c && c.name).filter(Boolean), ...out.pasa.map(q => q.cat).filter(Boolean)])]
  out.flags = toList(raw?.quiz?.flag).filter(q => q && q.img && q.answer)
    .map(q => ({ img: String(q.img), name: String(q.answer), alts: String(q.alts || '').split(',').map(x => x.trim()).filter(Boolean), points: optNum(q.points, 1, 100), duration: optNum(q.duration, 5, 300) }))
  const clues = toList(raw?.quiz?.clues).filter(q => q && q.category && q.clue1 && q.clue2 && q.info)
    .map(q => ({ category: String(q.category), clue1: String(q.clue1), clue2: String(q.clue2), info: String(q.info), alts: String(q.alts || '').split(',').map(x => x.trim()).filter(Boolean), points: optNum(q.points, 1, 100), duration: optNum(q.duration, 5, 300) }))
  out.clues = clues
  out.clueCats = [...new Set([...toList(raw?.quiz?.clueCats).map(c => c && c.name).filter(Boolean), ...clues.map(c => c.category)])]
  return out
}

let store = { ...fallback }
try {
  const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
  if (cached) store = { ...fallback, ...normalize(cached) }
} catch { /* yoksay */ }

export function getContent() { return store }

let inflight = null
let lastOk = 0
// Firebase'den içeriği yeniler. 60 sn içinde tekrar çağrılırsa mevcut olanı kullanır; hata olursa sessizce yedekte kalır.
export function refreshContent({ force = false, timeoutMs = 6000 } = {}) {
  if (inflight) return inflight
  if (!force && Date.now() - lastOk < 60000) return Promise.resolve(store)
  inflight = Promise.race([
    get(ref(db, 'content')).then(snap => {
      const raw = snap.val()
      if (raw) {
        store = { ...fallback, ...normalize(raw) }
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(raw)) } catch { /* yoksay */ }
      }
      lastOk = Date.now()
      return store
    }),
    new Promise(resolve => setTimeout(() => resolve(store), timeoutMs)),
  ]).catch(() => store).finally(() => { inflight = null })
  return inflight
}

export function getToxicity(nokCount) {
  const t = store.toxicity
  return t.find(x => x.max >= nokCount) || t[t.length - 1]
}
