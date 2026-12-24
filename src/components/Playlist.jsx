import { useState, useRef, useEffect } from 'react'
import { ref, set, update, get, onValue, runTransaction, serverTimestamp } from 'firebase/database'
import { cleanupOldSessions } from '../sessionCleanup.js'
import Navbar from './Navbar.jsx'
import QrCode from './QrCode.jsx'
import { playlistJoinUrl } from '../publicUrl.js'
import { db } from '../firebase.js'
import { getContent, refreshContent, PASA_LETTERS } from '../content.js'
import LogoImg, { pickForTier, brandfetchId } from './LogoImg.jsx'
import { shuffle } from '../confetti.js'
import { FLAGS } from '../data/quiz.js'

// ───────────────────────────────────────────────────────────────────────────
// Playlist (Quiz Show): sunucu birden çok oyun türünü tek listede oynatır, oyuncular telefonla katılır.
// Güvenlik/yapı: doğru cevaplar ve soru içeriği YALNIZCA sunucunun cihazında durur; Firebase'e sadece
// o anki sorunun türü/süresi/puanı, oyuncu cevapları ve "Göster" denince doğru cevap yazılır.
// ───────────────────────────────────────────────────────────────────────────

const KINDS = {
  logo:  { emoji: '🏷️', label: 'Logo Bilmece',   prompt: 'Bu hangi marka?',                 qtype: 'text', dur: 20, pts: 10, n: 5 },
  flag:  { emoji: '🏳️', label: 'Ülke Bilmece · Bayrak', prompt: 'Bu hangi ülkenin bayrağı?',        qtype: 'text', dur: 15, pts: 10, n: 5 },
  emoji: { emoji: '🧩', label: 'Ülke Bilmece · Emoji',  prompt: 'Emojiler hangi ülkeyi anlatıyor?', qtype: 'text', dur: 20, pts: 10, n: 5 },
  clues: { emoji: '💡', label: '2 İpucu 1 Bilgi', prompt: 'İki ipucundan 3. bilgiyi bul',     qtype: 'text', dur: 30, pts: 10, n: 5 },
  pasa:  { emoji: '🔤', label: 'Pasaparola', prompt: 'Harfe uygun cevabı bul', qtype: 'text', dur: 20, pts: 10, n: 29 },
  tf:    { emoji: '✅', label: 'Doğru / Yanlış', prompt: 'Bu bilgi doğru mu, yanlış mı?',     qtype: 'tf',   dur: 15, pts: 10, n: 8 },
}
// Ana ekrandaki tek "Ülke Bilmece" oyunu: sunucu kurulumda emojiden mi bayraktan mı bilineceğini seçer
const COUNTRY = { emoji: '🌍', label: 'Ülke Bilmece' }
const DEFAULT_ROUNDS = ['logo', 'flag', 'emoji', 'clues', 'pasa', 'tf'].map(k => ({ uid: k, cat: '', kind: k, on: k !== 'clues' && k !== 'pasa', n: KINDS[k].n, dur: KINDS[k].dur, pts: KINDS[k].pts, diff: k === 'logo' ? 'hepsi' : 'kolay' }))
const DIFFS = { kolay: '😊 Kolay', orta: '😤 Orta', zor: '🔥 Zor', hepsi: '🎲 Karışık' }
const HOST_KEY = 'ys_pl_host'
const ME_KEY = 'ys_pl_me'

function genCode() { return Math.random().toString(36).substr(2, 6).toUpperCase() }

// Yazım toleransı: küçük/büyük harf, Türkçe karakter, boşluk ve noktalama farkları yok sayılır
export function norm(s) {
  return String(s == null ? '' : s).toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
    .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/[^a-z0-9]/g, '')
}
// Sayı cevapları: "170", "1,70", "1.000" gibi yalnız sayıdan oluşan metni sayıya çevirir (değilse null).
// Oyuncu tahmininde metin içindeki ilk sayı alınır ("yaklaşık 170 cm" → 170).
function parseNum(t, loose) {
  let m = String(t == null ? '' : t).trim()
  if (loose) { const f = m.match(/-?\d[\d.,]*/); if (!f) return null; m = f[0].replace(/[.,]+$/, '') }
  if (/^-?\d{1,3}(\.\d{3})+$/.test(m)) m = m.replace(/\./g, '')   // 1.000 → binlik ayracı
  if (!/^-?\d+([.,]\d+)?$/.test(m)) return null
  return Number(m.replace(',', '.'))
}
function readJson(k) { try { return JSON.parse(localStorage.getItem(k) || 'null') } catch { return null } }
function writeJson(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)) } catch { /* yoksay */ } }

// Sunucu saatine göre şimdi (telefon/TV saati yanlış olsa da süre herkeste aynı)
function useServerClock() {
  const off = useRef(0)
  useEffect(() => {
    const un = onValue(ref(db, '.info/serverTimeOffset'), s => { off.current = s.val() || 0 })
    return () => un()
  }, [])
  return () => Date.now() + off.current
}

// 250 ms'de bir yeniden çizdirir (geri sayım için)
function useTick(active) {
  const [, setT] = useState(0)
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setT(t => t + 1), 250)
    return () => clearInterval(id)
  }, [active])
}

// TV kumandası: Yukarı/Aşağı odağı sıradaki öğeye taşır; eylem satırlarındaki düğmeler arasında Sol/Sağ gezer
export function navKeys(e) {
  const k = e.key
  if (k !== 'ArrowUp' && k !== 'ArrowDown' && k !== 'ArrowLeft' && k !== 'ArrowRight') return
  const t = e.target
  if (t.closest && t.closest('[data-stepper]') && (k === 'ArrowLeft' || k === 'ArrowRight')) return   // satır kendi işler
  if (t.tagName === 'INPUT' && (k === 'ArrowLeft' || k === 'ArrowRight')) return
  const root = e.currentTarget
  let list
  if (k === 'ArrowLeft' || k === 'ArrowRight') {
    const row = t.closest && t.closest('.lq-action-row'); if (!row) return
    list = [...row.querySelectorAll('button:not(:disabled)')]
  } else list = [...root.querySelectorAll('[data-nav], button:not(:disabled):not(.pl-arrow), .lq-guess-input:not(:disabled), .lq-code-input, .lq-input')]
  const i = list.indexOf(t.closest('[data-nav]') || t)
  if (i < 0) return
  const n = list[i + (k === 'ArrowUp' || k === 'ArrowLeft' ? -1 : 1)]
  if (n) { e.preventDefault(); n.focus() }
}

// Ayar satırı: Sol/Sağ değeri değiştirir, Tamam/Enter eylemi çalıştırır; fareyle de ◀ ▶ tıklanabilir
export function SetRow({ label, value, onLeft, onRight, onEnter, hint, autoFocus }) {
  const act = (fn) => (ev) => { ev.stopPropagation(); fn && fn() }
  return (
    <div className="pl-row" tabIndex={0} data-nav data-stepper autoFocus={autoFocus}
      onKeyDown={e => {
        if (e.key === 'ArrowLeft' && onLeft) { e.preventDefault(); onLeft() }
        else if (e.key === 'ArrowRight' && onRight) { e.preventDefault(); onRight() }
        else if ((e.key === 'Enter' || e.key === ' ') && onEnter) { e.preventDefault(); onEnter() }
      }}
      onClick={() => onEnter && onEnter()}>
      <span className="pl-row-label">{label}{hint && <small>{hint}</small>}</span>
      <span className="pl-row-val">
        {onLeft && <button className="pl-arrow" tabIndex={-1} onClick={act(onLeft)}>◀</button>}
        <b>{value}</b>
        {onRight && <button className="pl-arrow" tabIndex={-1} onClick={act(onRight)}>▶</button>}
      </span>
    </div>
  )
}

export default function Playlist({ onHome, joinCode, only }) {
  const meta = only === 'country' ? COUNTRY : only ? KINDS[only] : null
  const title = meta ? meta.emoji + ' ' + meta.label : '🎬 Playlist'
  const nowMs = useServerClock()
  const [mode, setMode] = useState(joinCode ? 'join' : null) // null | 'host' | 'join'
  const [role, setRole] = useState(null)
  const [joined, setJoined] = useState(false)
  const [code, setCode] = useState('')
  const [myName, setMyName] = useState('')
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [rounds, setRounds] = useState(() => { const k0 = only === 'country' ? 'emoji' : only; return only ? [{ uid: only, cat: '', kind: k0, on: true, n: KINDS[k0].n, dur: KINDS[k0].dur, pts: KINDS[k0].pts, diff: 'kolay' }] : DEFAULT_ROUNDS })
    const [questions, setQuestions] = useState([])   // yalnızca sunucuda
  const [joinCodeInput, setJoinCodeInput] = useState(joinCode || (readJson(ME_KEY)?.code) || '')
  const [joinNameInput, setJoinNameInput] = useState(() => (readJson(ME_KEY)?.name) || '')
  const [textInput, setTextInput] = useState('')
  const [resume, setResume] = useState(null)
  const unsubRef = useRef(null)
  const sessionRef = useRef(null)
  const appliedRef = useRef(-1)   // puanı işlenen son soru

  // Geri tuşu koruması: açık oturum varken App onay sorar
  useEffect(() => { window.__ysActive = joined; return () => { window.__ysActive = false } }, [joined])
  useEffect(() => { refreshContent() }, [])
  // TV: kurulum ekranı açılınca ilk satıra odaklan
  useEffect(() => {
    if (mode !== 'host' || joined) return
    const t = setTimeout(() => document.querySelector('.pl-setup [data-nav]')?.focus(), 60)
    return () => clearTimeout(t)
  }, [mode, joined])
  useEffect(() => () => { if (unsubRef.current) unsubRef.current() }, [])

  // Yarım kalan sunucu oturumu var mı?
  useEffect(() => {
    const h = readJson(HOST_KEY)
    if (!h || !h.code || !Array.isArray(h.questions)) return
    get(ref(db, 'sessions/' + h.code)).then(s => { const d = s.val(); if (d && d.kind === 'playlist' && d.status !== 'ended') setResume(h) }).catch(() => {})
  }, [])

  const q = data?.qi != null && role === 'host' ? questions[data.qi] : null
  const phase = data?.phase
  const endsAt = data?.endsAt || 0
  const paused = data?.pausedLeft != null
  const leftMs = paused ? data.pausedLeft : Math.max(0, endsAt - nowMs())
  const running = data?.status === 'play' && phase === 'answering' && !paused
  useTick(data?.status === 'play')

  // Pasaparola: harfin süresi bitince cevaplar kendiliğinden açılır (sunucu ✅/❌ ile düzeltebilir)
  const autoRev = useRef(-1)
  useEffect(() => {
    if (phase === 'answering') autoRev.current = -1
    if (role !== 'host' || data?.status !== 'play' || phase !== 'timeup') return
    if (questions[data.qi]?.kind !== 'pasa' || autoRev.current === data.qi) return
    autoRev.current = data.qi
    hostReveal()
  })

  // Sunucu: süre dolunca otomatik "Süre bitti"
  const timeupSent = useRef(-1)
  useEffect(() => {
    if (role !== 'host' || data?.status !== 'play') return
    if (phase === 'answering' && leftMs > 0) { timeupSent.current = -1; return }
    if (!running || leftMs > 0 || timeupSent.current === data.qi) return
    timeupSent.current = data.qi
    update(sessionRef.current, { phase: 'timeup' })
  })

  function subscribe(c) {
    sessionRef.current = ref(db, 'sessions/' + c)
    if (unsubRef.current) unsubRef.current()
    unsubRef.current = onValue(sessionRef.current, snap => setData(snap.val()))
  }
  function leave() {
    if (unsubRef.current) { unsubRef.current(); unsubRef.current = null }
    sessionRef.current = null
    setRole(null); setJoined(false); setData(null); setCode(''); setErr(''); setMode(null); setQuestions([])
  }

  // ───────── Sunucu: liste kurma ─────────
  async function buildPlaylist() {
    const out = []
    const content = getContent()
    for (const r of rounds) {
      if (!r.on || r.n < 1) continue
      const K = KINDS[r.kind]
      const base = { kind: r.kind, qtype: K.qtype }
      const dflt = (it) => ({ points: it.points || r.pts, duration: it.duration || r.dur })
      if (r.kind === 'logo') {
        if (!brandfetchId()) { setErr('Brandfetch Client ID girilmemiş (public/config.js).'); return null }
        const list = await pickForTier(content.logos, r.diff, r.n, r.cat)
        if (!list.length && r.cat) { setErr(`Logo Bilmece: “${r.cat}” kategorisinde ${DIFFS[r.diff]} seviyede logo yok.`); return null }
        list.forEach(l => out.push({ ...base, ...dflt(l), logo: { name: l.name, domain: l.domain || '', type: l.type, img: l.img }, answer: l.name, accept: [l.name] }))
        if (!list.length) { setErr('Logolar yüklenemedi — internet bağlantısını kontrol et.'); return null }
      } else if (r.kind === 'flag') {
        // yerleşik bayraklar (flagcdn) + admin'den yüklenenler (görsel + cevap)
        shuffle([...FLAGS, ...content.flags]).slice(0, r.n).forEach(f => out.push({ ...base, ...dflt(f), flag: f.iso, flagImg: f.img, answer: f.name, accept: [f.name, ...(f.alts || [])] }))
      } else if (r.kind === 'emoji') {
        shuffle(content.emoji).slice(0, r.n).forEach(e => out.push({ ...base, ...dflt(e), emoji: e.emoji, answer: e.answer, accept: [e.answer, ...(e.alts || [])] }))
      } else if (r.kind === 'clues') {
        const pool = content.clues.filter(c => !r.cat || c.category === r.cat)
        if (!pool.length) { setErr('2 İpucu 1 Bilgi için seçili kategoride soru yok (admin panelinden ekle).'); return null }
        shuffle(pool).slice(0, r.n).forEach(c => out.push({ ...base, ...dflt(c), clue1: c.clue1, clue2: c.clue2, category: c.category, answer: c.info, accept: [c.info, ...(c.alts || [])] }))
      } else if (r.kind === 'pasa') {
        // Seçili kategoriden (boşsa hepsinden) her harf için bir soru: A'dan Z'ye sırayla
        const pool = content.pasa.filter(x => !r.cat || x.cat === r.cat)
        const letters = PASA_LETTERS.filter(l => pool.some(x => x.letter === l))
        if (!letters.length) { setErr(r.cat ? `Pasaparola: “${r.cat}” kategorisinde soru yok.` : 'Pasaparola için soru yok. Admin panelinden “Pasaparola · Sorular” sekmesine soru ekle.'); return null }
        letters.forEach(l => { const x = shuffle(pool.filter(y => y.letter === l))[0]
          out.push({ ...base, ...dflt(x), letter: l, ptype: x.type, q: x.q, category: r.cat || x.cat || '', answer: x.answer, accept: [x.answer, ...(x.alts || [])] }) })
      } else if (r.kind === 'tf') {
        shuffle(content.tf).slice(0, r.n).forEach(t => out.push({ ...base, ...dflt(t), text: t.text, tfAnswer: t.answer, answer: t.answer ? 'DOĞRU' : 'YANLIŞ' }))
      }
    }
    if (!out.length) { setErr('Listeye en az bir oyun ekle.'); return null }
    return out
  }

  async function createSession() {
    if (busy) return
    setErr(''); setBusy(true)
    const list = await buildPlaylist()
    setBusy(false)
    if (!list) return
    const c = genCode(), name = 'Sunucu'
    cleanupOldSessions()
    setQuestions(list); setMyName(name); setRole('host'); setCode(c)
    writeJson(HOST_KEY, { code: c, host: name, questions: list })
    set(ref(db, 'sessions/' + c), { kind: 'playlist', host: name, status: 'lobby', createdAt: serverTimestamp(), total: list.length, players: {} })
      .then(() => { setJoined(true); subscribe(c) })
      .catch(e => setErr('Firebase hatası: ' + e.message))
  }
  function resumeHost() {
    const h = resume; if (!h) return
    setQuestions(h.questions); setMyName(h.host || 'Sunucu'); setRole('host'); setCode(h.code); setJoined(true); setMode('host'); subscribe(h.code)
    appliedRef.current = -1
  }

  function showQuestion(i) {
    const k = questions[i]
    return update(sessionRef.current, {
      qi: i, phase: 'answering', qtype: k.qtype, roundTitle: KINDS[k.kind].emoji + ' ' + KINDS[k.kind].label + (k.kind === 'pasa' ? ' · ' + k.letter : k.category ? ' · ' + k.category : ''),
      letter: k.kind === 'pasa' ? k.letter : null, ptype: k.kind === 'pasa' ? k.ptype : null,
      points: k.points, duration: k.duration, endsAt: nowMs() + k.duration * 1000, pausedLeft: null, answers: null, reveal: null,
    })
  }
  function hostStart() {
    appliedRef.current = -1
    update(sessionRef.current, { status: 'play' }).then(() => showQuestion(0))
  }
  function hostPause() { update(sessionRef.current, { pausedLeft: Math.max(0, endsAt - nowMs()) }) }
  function hostResume() { update(sessionRef.current, { endsAt: nowMs() + data.pausedLeft, pausedLeft: null }) }
  function hostAddTime(sec) {
    if (paused) update(sessionRef.current, { pausedLeft: Math.max(0, data.pausedLeft + sec * 1000) })
    else update(sessionRef.current, { endsAt: Math.max(nowMs(), endsAt) + sec * 1000, phase: 'answering' })
  }
  function hostPoints(delta) { update(sessionRef.current, { points: Math.max(1, (data.points || 1) + delta) }) }
  function judge(k, a) {
    if (!a) return false
    if (k.qtype === 'tf') return a.v === (k.tfAnswer ? 'D' : 'Y')
    const n = norm(a.v)
    return !!n && k.accept.some(x => norm(x) === n)
  }
  function hostReveal() {
    const k = questions[data.qi]; const answers = data.answers || {}
    const ok = {}
    const target = k.qtype === 'text' ? parseNum(k.answer) : null
    if (target != null) {
      // Cevap bir sayıysa: en yakın tahmin(ler) doğru sayılır (eşitlikte hepsi); sayı yazmayanlar yanlış
      const diffs = {}
      Object.keys(data.players || {}).forEach(p => { const g = answers[p] ? parseNum(answers[p].v, true) : null; if (g != null) diffs[p] = Math.abs(g - target) })
      const best = Math.min(...Object.values(diffs))
      Object.keys(data.players || {}).forEach(p => { ok[p] = p in diffs && diffs[p] === best })
    } else Object.keys(data.players || {}).forEach(p => { ok[p] = judge(k, answers[p]) })
    update(sessionRef.current, { phase: 'revealed', pausedLeft: null, reveal: { answer: k.answer, ok } })
  }
  function hostToggle(p) { set(ref(db, 'sessions/' + code + '/reveal/ok/' + p), !data.reveal?.ok?.[p]) }
  async function hostNext() {
    const i = data.qi
    if (appliedRef.current !== i) {
      appliedRef.current = i
      const ok = data.reveal?.ok || {}
      await Promise.all(Object.keys(ok).filter(p => ok[p]).map(p =>
        runTransaction(ref(db, 'sessions/' + code + '/players/' + p + '/score'), s => (s || 0) + (data.points || 0))))
    }
    if (i + 1 >= questions.length) return hostEnd()
    showQuestion(i + 1)
  }
  // Cevabı göstermeden sıradaki soruya geç (puan işlenmez)
  function hostSkip() {
    const i = data.qi
    if (i + 1 >= questions.length) return hostEnd()
    showQuestion(i + 1)
  }
  function hostEnd() { update(sessionRef.current, { status: 'ended' }).then(() => writeJson(HOST_KEY, null)) }
  function hostAdjust(p, delta) { runTransaction(ref(db, 'sessions/' + code + '/players/' + p + '/score'), s => (s || 0) + delta) }

  // ───────── Oyuncu ─────────
  function joinSession() {
    const c = joinCodeInput.trim().toUpperCase()
    const name = joinNameInput.trim().replace(/[.#$[\]/]/g, '').slice(0, 20)
    if (c.length < 6) { setErr('6 karakterli kodu gir'); return }
    if (!name) { setErr('Adını gir'); return }
    get(ref(db, 'sessions/' + c)).then(snap => {
      const d = snap.val()
      if (!d || d.kind !== 'playlist') { setErr('Oturum bulunamadı'); return }
      if (d.status === 'ended') { setErr('Bu oyun sona ermiş'); return }
      // Aynı adla geri gelen oyuncu puanını korur (kopan oyuncu kaldığı yerden devam eder)
      const keep = d.players && d.players[name]
      const p = keep ? Promise.resolve() : set(ref(db, 'sessions/' + c + '/players/' + name), { score: 0 })
      p.then(() => {
        setErr(''); setMyName(name); setRole('player'); setCode(c); setJoined(true); subscribe(c)
        writeJson(ME_KEY, { code: c, name })
      }).catch(() => setErr('Katılırken hata oluştu, tekrar dene'))
    }).catch(() => setErr('Bağlantı hatası'))
  }
  function sendAnswer(v) {
    if (v == null || v === '') return
    set(ref(db, 'sessions/' + code + '/answers/' + myName), { v, at: serverTimestamp() })
  }

  const nav = (
    <Navbar
      onHome={() => { leave(); onHome() }}
      center={joined ? <div className="nav-game-badge">{title}{data?.total && data?.status === 'play' ? ` — ${(data.qi || 0) + 1}/${data.total}` : ''}</div> : null}
      right={joined ? <button className="nav-btn" onClick={leave}>Çık</button> : null}
    />
  )

  // ═════ Giriş ekranları ═════
  if (!joined) {
    return (
      <>
        {nav}
        <div className="screen screen-lq" onKeyDown={navKeys}>
          {err && <div className="lq-err">{err}</div>}
          {!mode && (
            <div className="lq-mode-card">
              <div style={{ fontSize: 56, marginBottom: 4 }}>{meta ? meta.emoji : '🎬'}</div>
              <h2 style={{ fontSize: 24, fontWeight: 900, marginBottom: 6 }}>{meta ? meta.label : 'Playlist'}</h2>
              <p style={{ color: 'var(--text-muted)', fontSize: 14, marginBottom: 24, textAlign: 'center' }}>{only ? 'Telefonlardan yarış — sunucu ol ya da katıl.' : 'Birden çok oyun tek listede, tek kodla.'}</p>
              <div className="lq-mode-options">
                {resume && (
                  <button className="lq-mode-btn" onClick={resumeHost}>
                    <span className="lq-mode-icon">▶️</span>
                    <div className="lq-mode-text"><div className="lq-mode-title">Devam eden oyunu sürdür</div><div className="lq-mode-sub">Kod: {resume.code}</div></div>
                  </button>
                )}
                <button className="lq-mode-btn" onClick={() => { setMode('host'); setErr('') }} autoFocus>
                  <span className="lq-mode-icon">🎤</span>
                  <div className="lq-mode-text"><div className="lq-mode-title">Sunucu Ol</div><div className="lq-mode-sub">Listeyi kur, oyuncuları QR ile davet et</div></div>
                </button>
                <button className="lq-mode-btn" onClick={() => { setMode('join'); setErr('') }}>
                  <span className="lq-mode-icon">🔑</span>
                  <div className="lq-mode-text"><div className="lq-mode-title">Oturuma Katıl</div><div className="lq-mode-sub">Sunucunun verdiği kodla gir</div></div>
                </button>
              </div>
            </div>
          )}

          {mode === 'host' && (() => {
            const upd = (i, patch) => setRounds(rs => rs.map((x, j) => j === i ? { ...x, ...patch } : x))
            const step = (v, d, lo, hi) => Math.max(lo, Math.min(hi, v + d))
            const cycle = (list, cur, d) => list[(list.indexOf(cur) + d + list.length) % list.length]
            const cats = ['', ...getContent().clueCats]
            const lcats = ['', ...getContent().logoCats]
            const pcats = ['', ...getContent().pasaCats]
            const logoCount = c => getContent().logos.filter(l => !c || l.cat === c).length
            const move = (i, d) => setRounds(rs => { const a = [...rs]; const j = i + d; if (j < 0 || j >= a.length) return rs; [a[i], a[j]] = [a[j], a[i]]; return a })
            return (
              <div className="lq-card pl-setup">
                <h3>🎤 {meta ? meta.label : 'Playlist'} kur</h3>
                <p>{only ? 'Yukarı/aşağı ile satır seç, sol/sağ ile değeri değiştir.' : 'Yukarı/aşağı: satır seç · Sol/sağ: değeri değiştir · Tamam: aç/kapat. Oyunun satırında sol/sağ sırayı değiştirir.'}</p>
                {rounds.map((r, i) => (
                  <div className="pl-round" key={r.uid}>
                    {!only && (
                      <SetRow autoFocus={i === 0} label={KINDS[r.kind].emoji + ' ' + KINDS[r.kind].label}
                        hint={(r.kind === 'clues' || r.kind === 'logo') && r.cat ? r.cat : undefined}
                        value={r.on ? '✔ AÇIK' : '✖ KAPALI'}
                        onEnter={() => upd(i, { on: !r.on })}
                        onLeft={i > 0 ? () => move(i, -1) : undefined} onRight={i < rounds.length - 1 ? () => move(i, 1) : undefined} />
                    )}
                    {r.on && (
                      <>
                        {only === 'country' && (
                          <SetRow label="Nasıl bilinsin?" value={r.kind === 'emoji' ? '🧩 Emojiden bil' : '🏳️ Bayraktan bil'}
                            onLeft={() => upd(i, { kind: r.kind === 'emoji' ? 'flag' : 'emoji', dur: KINDS[r.kind === 'emoji' ? 'flag' : 'emoji'].dur, pts: KINDS[r.kind === 'emoji' ? 'flag' : 'emoji'].pts })}
                            onRight={() => upd(i, { kind: r.kind === 'emoji' ? 'flag' : 'emoji', dur: KINDS[r.kind === 'emoji' ? 'flag' : 'emoji'].dur, pts: KINDS[r.kind === 'emoji' ? 'flag' : 'emoji'].pts })} />
                        )}
                        {r.kind === 'pasa' && <SetRow autoFocus label="Kategori" value={r.cat ? `${r.cat} (${getContent().pasa.filter(q => q.cat === r.cat).length} soru)` : `Karışık (${getContent().pasa.length} soru)`}
                          onLeft={() => upd(i, { cat: cycle(pcats, r.cat, -1) })} onRight={() => upd(i, { cat: cycle(pcats, r.cat, 1) })} />}
                        {r.kind !== 'pasa' && <SetRow autoFocus={!!only} label="Soru sayısı" value={r.n} onLeft={() => upd(i, { n: step(r.n, -1, 1, 30) })} onRight={() => upd(i, { n: step(r.n, 1, 1, 30) })} />}
                        <SetRow label="Süre" value={r.dur + ' sn'} onLeft={() => upd(i, { dur: step(r.dur, -5, 5, 300) })} onRight={() => upd(i, { dur: step(r.dur, 5, 5, 300) })} />
                        <SetRow label="Puan" value={r.pts} onLeft={() => upd(i, { pts: step(r.pts, -5, 5, 100) })} onRight={() => upd(i, { pts: step(r.pts, 5, 5, 100) })} />
                        {r.kind === 'logo' && <SetRow label="Seviye" value={DIFFS[r.diff]} onLeft={() => upd(i, { diff: cycle(Object.keys(DIFFS), r.diff, -1) })} onRight={() => upd(i, { diff: cycle(Object.keys(DIFFS), r.diff, 1) })} />}
                        {r.kind === 'logo' && <SetRow label="Kategori" value={r.cat ? `${r.cat} (${logoCount(r.cat)})` : 'Karışık'}
                          onLeft={() => upd(i, { cat: cycle(lcats, r.cat, -1) })} onRight={() => upd(i, { cat: cycle(lcats, r.cat, 1) })} />}
                        {r.kind === 'clues' && <SetRow label="Kategori" value={r.cat ? `${r.cat} (${getContent().clues.filter(q => q.category === r.cat).length})` : 'Karışık'}
                          onLeft={() => upd(i, { cat: cycle(cats, r.cat, -1) })} onRight={() => upd(i, { cat: cycle(cats, r.cat, 1) })} />}
                        {(r.kind === 'clues' || r.kind === 'logo') && rounds.filter(x => x.kind === r.kind).length > 1 && <SetRow label="🗑 Bu turu kaldır" value="Tamam" onEnter={() => setRounds(rs => rs.filter((_, j) => j !== i))} />}
                      </>
                    )}
                  </div>
                ))}
                {!only && <SetRow label="➕ Başka kategoriyle 2 İpucu 1 Bilgi turu ekle" value="Tamam" onEnter={() => setRounds(rs => [...rs, { uid: 'clues' + Date.now(), cat: '', kind: 'clues', on: true, n: KINDS.clues.n, dur: KINDS.clues.dur, pts: KINDS.clues.pts, diff: 'kolay' }])} />}
                {!only && <SetRow label="➕ Başka kategoriyle Logo Bilmece turu ekle" value="Tamam" onEnter={() => setRounds(rs => [...rs, { uid: 'logo' + Date.now(), cat: '', kind: 'logo', on: true, n: KINDS.logo.n, dur: KINDS.logo.dur, pts: KINDS.logo.pts, diff: 'hepsi' }])} />}
                {rounds.some(r => r.kind === 'clues' && r.on) && !getContent().clues.length && <div className="lq-info" style={{ fontSize: 12 }}>💡 2 İpucu 1 Bilgi için admin panelinden kategori ve soru eklemelisin.</div>}
                <button className="lq-btn lq-btn-primary" data-nav onClick={createSession} disabled={busy} style={{ marginTop: 10 }}>{busy ? 'Hazırlanıyor…' : 'Oturum Oluştur'}</button>
              </div>
            )
          })()}

          {mode === 'join' && (
            <div className="lq-card">
              <h3>🔑 Oturuma Katıl</h3>
              <p>Sunucunun verdiği 6 haneli kodu ve adını gir. Bağlantın koptuysa aynı adla girersen puanın korunur.</p>
              <input className="lq-code-input" placeholder="KOD" maxLength={6} value={joinCodeInput} onChange={e => setJoinCodeInput(e.target.value.toUpperCase())} />
              <input className="lq-input" placeholder="Adın" value={joinNameInput} onChange={e => setJoinNameInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') joinSession() }} />
              <button className="lq-btn lq-btn-primary" onClick={joinSession}>Katıl</button>
            </div>
          )}

          <button className="btn-secondary" style={{ maxWidth: 440 }} onClick={() => { if (mode) { setMode(null); setErr('') } else onHome() }}>← {mode ? 'Geri' : 'Ana menü'}</button>
        </div>
      </>
    )
  }

  const players = Object.keys(data?.players || {})
  const status = data?.status || 'lobby'
  const answers = data?.answers || {}
  const revealed = phase === 'revealed'
  const scoreOf = p => data?.players?.[p]?.score || 0
  const ranking = [...players].sort((a, b) => scoreOf(b) - scoreOf(a))

  // ═════ Final ═════
  if (status === 'ended') {
    const medals = ['🥇', '🥈', '🥉']
    return (
      <>
        {nav}
        <div className="screen screen-lq" onKeyDown={navKeys}>
          <div style={{ textAlign: 'center', marginBottom: 24 }}>
            <div style={{ fontSize: 64, marginBottom: 8 }}>🏆</div>
            <div className="end-title">{ranking.length ? `${ranking[0]} Kazandı! 🎉` : 'Oyun Bitti!'}</div>
            <div className="end-sub">{data?.total} soru oynandı</div>
          </div>
          {ranking.map((name, i) => (
            <div className={'lq-score-row' + (i === 0 ? ' first' : '')} key={name}>
              <span style={{ fontSize: 18, width: 26 }}>{medals[i] || (i + 1)}</span>
              <span style={{ flex: 1, fontSize: 15, fontWeight: 700, textAlign: 'left' }}>{name}</span>
              <span style={{ fontSize: 20, fontWeight: 800 }}>{scoreOf(name)} <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>puan</span></span>
            </div>
          ))}
          <button className="lq-btn lq-btn-outline" style={{ maxWidth: 420, marginTop: 16 }} onClick={() => { leave(); onHome() }}>Ana menü</button>
        </div>
      </>
    )
  }

  // ═════ Lobi ═════
  if (status === 'lobby') {
    return (
      <>
        {nav}
        <div className="screen screen-lq" onKeyDown={navKeys}>
          {role === 'host' ? (
            <>
              <div className="session-display">
                <div className="code-label">Oturum Kodu</div>
                <div className="code-val">{code}</div>
                <div style={{ display: 'flex', justifyContent: 'center', margin: '12px 0 8px' }}><QrCode url={playlistJoinUrl(code)} size={200} /></div>
                <div className="code-hint">Oyuncular QR'ı okutur ya da uygulamada → Playlist → Oturuma Katıl → bu kodu girer</div>
              </div>
              <div className="lq-player-list">
                <div className="pl-label">Katılanlar ({players.length})</div>
                {players.length === 0 ? <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Oyuncular bekleniyor…</div>
                  : players.map(p => <span className="lq-chip" key={p}>👤 {p}</span>)}
              </div>
              <div className="lq-info" style={{ maxWidth: 520 }}>{data?.total} soru hazır: {questions.length ? [...new Set(questions.map(k => KINDS[k.kind].emoji + ' ' + KINDS[k.kind].label))].join(' · ') : ''}</div>
              <div className="lq-action-row">
                <button className="lq-btn lq-btn-primary" disabled={players.length === 0} onClick={hostStart} autoFocus>
                  {players.length === 0 ? 'En az 1 oyuncu bekleniyor' : `Başlat (${players.length} oyuncu)`}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="lq-info">Sunucunun oyunu başlatması bekleniyor…</div>
              <div className="lq-player-list">
                <div className="pl-label">Katılanlar — {players.length} kişi</div>
                {players.map(p => <span className="lq-chip" key={p}>{p}</span>)}
              </div>
            </>
          )}
        </div>
      </>
    )
  }

  const secs = Math.ceil(leftMs / 1000)
  const timeUp = phase === 'timeup' || (phase === 'answering' && !paused && leftMs <= 0)
  const timerCls = 'pl-timer' + (secs <= 5 && phase === 'answering' ? ' low' : '')

  // ═════ Sunucu: oyun ═════
  if (role === 'host') {
    const k = q
    const answeredN = players.filter(p => answers[p]).length
    return (
      <>
        {nav}
        <div className="screen screen-lq pl-hostscreen" onKeyDown={navKeys}>
          <div className="pl-hgrid"><div className="pl-hl">
          <div className="pl-top">
            <span className="pl-round-badge">{data.roundTitle}</span>
            <span className="pl-points">{data.points} puan</span>
            <span className={timerCls}>{phase === 'answering' ? (paused ? '⏸ ' : '⏱ ') + secs : timeUp ? '⏰ Süre bitti' : ''}</span>
          </div>
          {k && (
            <div className={'logo-frame pl-frame' + (k.kind === 'logo' && k.logo?.type === 'icon' && !revealed ? ' blurred' : '')}>
              {k.kind === 'logo' && <LogoImg logo={k.logo} />}
              {k.kind === 'flag' && <img src={k.flagImg || `https://flagcdn.com/w640/${k.flag}.png`} alt="bayrak" style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 8 }} />}
              {k.kind === 'emoji' && <div className="pl-emoji">{k.emoji}</div>}
              {k.kind === 'tf' && <div className="pl-text">{k.text}</div>}
              {k.kind === 'pasa' && (
                <div className="pl-pasa">
                  <div className="pl-pasa-head"><span className="pl-pasa-letter">{k.letter}</span><span>{k.ptype === 'içerir' ? 'harfini içerir' : 'ile başlar'}</span></div>
                  <div className="pl-text">{k.q}</div>
                </div>
              )}
              {k.kind === 'clues' && (
                <div className="pl-clues">
                  <div className="pl-clue"><b>1. İpucu</b>{k.clue1}</div>
                  <div className="pl-clue"><b>2. İpucu</b>{k.clue2}</div>
                  <div className={'pl-clue pl-info' + (revealed ? ' open' : '')}><b>3. Bilgi</b>{revealed ? k.answer : '? ? ?'}</div>
                </div>
              )}
            </div>
          )}
          <div style={{ textAlign: 'center', color: 'var(--text-muted)', marginBottom: 12, fontSize: 15 }}>
            {k ? KINDS[k.kind].prompt : ''}{k && k.qtype === 'text' && parseNum(k.answer) != null ? <div className="lq-info" style={{ fontSize: 13, marginTop: 6 }}>🎯 Cevap bir sayı: en yakın tahmin doğru sayılır</div> : null}{revealed && k ? <div className="pl-answer">{k.kind === 'clues' ? 'Bilgi' : 'Doğru cevap'}: <b>{data.reveal?.answer}</b></div> : null}
          </div>

          </div><div className="pl-hr">
          <div className="guesses-box">
            <div className="gb-title"><span>Cevaplar</span><span>{answeredN}/{players.length} cevapladı</span></div>
            {players.map(p => {
              const a = answers[p]
              const ok = data.reveal?.ok?.[p]
              if (!revealed) {
                return (
                  <div className="guess-row" key={p}>
                    <span className="guess-player">{p}</span>
                    {a ? <span className="guess-text masked" style={{ color: '#86efac' }}>✓ {p} cevapladı</span>
                      : <span className="guess-pending">{timeUp ? 'cevap yok' : <>yazıyor… <span className="waiting-dot" /></>}</span>}
                  </div>
                )
              }
              return (
                <div className={'guess-row' + (ok ? ' correct' : ' wrong')} key={p}>
                  <span className="guess-player">{p}</span>
                  <span className="guess-text">{a ? (k.qtype === 'tf' ? (a.v === 'D' ? 'Doğru' : 'Yanlış') : a.v) : '—'}</span>
                  <div className="mark-btns">
                    <button className="mk-btn mk-ok" title="Doğru say" onClick={() => !ok && hostToggle(p)}>✅</button>
                    <button className="mk-btn mk-no" title="Yanlış say" onClick={() => ok && hostToggle(p)}>❌</button>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="lq-player-list" style={{ marginBottom: 12 }}>
            <div className="pl-label">Puan durumu</div>
            {ranking.map(p => (
              <span className="lq-chip" key={p}>
                👤 {p} · {scoreOf(p)}
                <button className="pl-adj" title="Puan düş" onClick={() => hostAdjust(p, -(data.points || 1))}>−</button>
                <button className="pl-adj" title="Puan ekle" onClick={() => hostAdjust(p, data.points || 1)}>+</button>
              </span>
            ))}
          </div>

          </div></div>
          <div className="pl-hbar"><div className="lq-action-row" style={{ flexWrap: 'wrap' }}>
            {!revealed && (
              <>
                {phase === 'answering' && (paused
                  ? <button className="lq-btn lq-btn-outline" style={{ flex: '0 0 auto', width: 'auto' }} onClick={hostResume}>▶ Devam</button>
                  : <button className="lq-btn lq-btn-outline" style={{ flex: '0 0 auto', width: 'auto' }} onClick={hostPause}>⏸ Duraklat</button>)}
                <button className="lq-btn lq-btn-outline" style={{ flex: '0 0 auto', width: 'auto' }} onClick={() => hostAddTime(10)}>+10 sn</button>
                <button className="lq-btn lq-btn-outline" style={{ flex: '0 0 auto', width: 'auto' }} onClick={() => hostPoints(-5)}>Puan −5</button>
                <button className="lq-btn lq-btn-outline" style={{ flex: '0 0 auto', width: 'auto' }} onClick={() => hostPoints(5)}>Puan +5</button>
                <button className="lq-btn lq-btn-outline" style={{ flex: '0 0 auto', width: 'auto' }} onClick={hostSkip}>Geç →</button>
                <button className="lq-btn lq-btn-primary" onClick={hostReveal} autoFocus={timeUp}>🔍 Cevabı Göster</button>
              </>
            )}
            {revealed && (
              <>
                <button className="lq-btn lq-btn-green" onClick={hostNext} autoFocus>{(data.qi || 0) + 1 >= data.total ? 'Bitir ve Skorlar 🏁' : 'İleri →'}</button>
                <button className="lq-btn lq-btn-outline" onClick={hostEnd}>Oyunu Bitir</button>
              </>
            )}
          </div></div>
        </div>
      </>
    )
  }

  // ═════ Oyuncu: oyun ═════
  const mine = answers[myName]
  const canAnswer = phase === 'answering' && !paused && leftMs > 0 && !mine
  const myOk = data?.reveal?.ok?.[myName]
  return (
    <>
      {nav}
      <div className="screen screen-lq" onKeyDown={navKeys}>
        <div className="pl-top">
          <span className="pl-round-badge">{data?.roundTitle}</span>
          <span className="pl-points">{data?.points} puan</span>
          <span className={timerCls}>{phase === 'answering' ? (paused ? '⏸ ' : '⏱ ') + secs : timeUp ? '⏰ Süre bitti' : ''}</span>
        </div>
        <div className="logo-frame pl-frame-phone" style={{ flexDirection: 'column', gap: 6, textAlign: 'center' }}>
          {data?.letter
            ? <><div className="pl-pasa-letter big">{data.letter}</div><div style={{ fontSize: 15, fontWeight: 700 }}>{data.ptype === 'içerir' ? 'harfini içerir' : 'ile başlar'} · soruya ekrandan bak</div></>
            : <><div style={{ fontSize: 54 }}>📺</div><div style={{ fontSize: 15, fontWeight: 700 }}>Soruya ekrandan bak</div></>}
        </div>
        {!revealed && data?.qtype === 'text' && (
          <div className="lq-guess-row">
            <input className="lq-guess-input" placeholder={data?.roundTitle?.includes('İpucu') ? '3. bilgiyi yaz…' : 'Cevabın…'} value={mine ? mine.v : textInput} disabled={!canAnswer}
              onChange={e => setTextInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && canAnswer) { sendAnswer(textInput.trim()); setTextInput('') } }} />
            <button className="lq-btn lq-btn-primary" style={{ width: 'auto', padding: '13px 22px' }} disabled={!canAnswer || !textInput.trim()}
              onClick={() => { sendAnswer(textInput.trim()); setTextInput('') }}>Gönder</button>
          </div>
        )}
        {!revealed && data?.qtype === 'tf' && (
          <div className="pl-tf">
            <button className={'pl-tf-btn yes' + (mine?.v === 'D' ? ' picked' : '')} disabled={!canAnswer} onClick={() => sendAnswer('D')}>✅ Doğru</button>
            <button className={'pl-tf-btn no' + (mine?.v === 'Y' ? ' picked' : '')} disabled={!canAnswer} onClick={() => sendAnswer('Y')}>❌ Yanlış</button>
          </div>
        )}
        {!revealed && mine && <div className="lq-submitted">✅ Cevabın alındı!</div>}
        {!revealed && !mine && timeUp && <div className="lq-info">Süre bitti — cevap gönderemedin.</div>}
        {revealed && (
          <div style={{
            borderRadius: 12, padding: 14, fontWeight: 700, maxWidth: 420, width: '100%', textAlign: 'center',
            ...(myOk ? { background: 'rgba(34,197,94,.15)', border: '1px solid rgba(34,197,94,.4)', color: '#86efac' }
              : { background: 'rgba(239,68,68,.1)', border: '1px solid rgba(239,68,68,.3)', color: '#fca5a5' }),
          }}>
            <div>{myOk ? `✅ Doğru! +${data?.points} puan` : mine ? '❌ Olmadı' : '— Cevap vermedin'}</div>
            <div style={{ fontSize: 13, fontWeight: 600, marginTop: 6, color: 'var(--text)' }}>Doğru cevap: {data.reveal?.answer}</div>
          </div>
        )}
        <div className="lq-chip" style={{ marginTop: 16 }}>Puanın: {scoreOf(myName)}</div>
      </div>
    </>
  )
}
