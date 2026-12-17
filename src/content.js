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
const fallback = {
  comedy: GAMES.comedy.cards,
  oknokQuestions: OKNOK_QUESTIONS,
  toxicity: TOXICITY,
  logos: LQ_LOGOS,
  tf: TRUE_FALSE,
  emoji: EMOJI_COUNTRY,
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
  const big = toList(raw?.logos?.big).filter(okLogo)
  const small = toList(raw?.logos?.small).filter(okLogo)
  if (big.length || small.length) {
    out.logos = { big: big.length ? big : fallback.logos.big, small: small.length ? small : fallback.logos.small }
  }
  // Playlist soruları: gömülü liste + admin panelinden eklenenler (admin eklediğini gömülünün üstüne ekler)
  const optNum = (v, lo, hi) => (typeof v === 'number' && v >= lo && v <= hi ? v : undefined)
  const tf = toList(raw?.quiz?.tf).filter(q => q && typeof q.text === 'string' && q.text.trim() && (q.answer === 'doğru' || q.answer === 'yanlış' || typeof q.answer === 'boolean'))
    .map(q => ({ text: q.text, answer: q.answer === true || q.answer === 'doğru', points: optNum(q.points, 1, 100), duration: optNum(q.duration, 5, 300) }))
  if (tf.length) out.tf = [...fallback.tf, ...tf]
  const emo = toList(raw?.quiz?.emoji).filter(q => q && q.emoji && q.answer)
    .map(q => ({ emoji: String(q.emoji), answer: String(q.answer), alts: String(q.alts || '').split(',').map(x => x.trim()).filter(Boolean), points: optNum(q.points, 1, 100), duration: optNum(q.duration, 5, 300) }))
  if (emo.length) out.emoji = [...fallback.emoji, ...emo]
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
