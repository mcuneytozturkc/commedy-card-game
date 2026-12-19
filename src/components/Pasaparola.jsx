import { useState, useReducer, useRef, useEffect } from 'react'
import Navbar from './Navbar.jsx'
import { getContent, refreshContent, PASA_LETTERS } from '../content.js'
import { shuffle } from '../confetti.js'
import { SetRow, navKeys } from './Playlist.jsx'

// ───────────────────────────────────────────────────────────────────────────
// Pasaparola (klasik düello): iki oyuncu/takım, her birinin kendi harf halkası ve süre havuzu var.
// Doğru cevapta sıra aynı oyuncuda sürer; yanlış cevap ya da pasta sıra rakibe geçer, pas geçilen harf halkada
// bir sonraki turda tekrar sorulur. Cevaplar sözlüdür: sunucu kumandayla Doğru / Yanlış / Pas der.
// Oyun tek cihazda (TV) oynanır; Firebase gerekmez.
// ───────────────────────────────────────────────────────────────────────────

const COLORS = [{ name: '🔴 Kırmızı', color: '#ef4444' }, { name: '🔵 Mavi', color: '#3b82f6' }]

const open = l => !l.s || l.s === 'pass'                      // henüz çözülmemiş (bekleyen ya da pas geçilmiş)
const unresolved = p => p.letters.some(open)
const canPlay = p => p.bank > 0 && unresolved(p)
function nextIdx(p, from) {
  const n = p.letters.length
  for (let k = 1; k <= n; k++) { const i = (from + k) % n; if (open(p.letters[i])) return i }
  return -1
}

// Her harf için havuzdan iki oyuncuya (mümkünse) farklı sorular dağıtır; sorusu olmayan harf halkaya girmez
function buildGame(pool, seconds) {
  const by = {}
  pool.forEach(q => { (by[q.letter] = by[q.letter] || []).push(q) })
  const letters = PASA_LETTERS.filter(l => by[l] && by[l].length)
  if (!letters.length) return null
  const picks = letters.map(ch => { const qs = shuffle(by[ch]); return [qs[0], qs[1] || qs[0]] })
  const players = COLORS.map((c, pi) => {
    const p = { ...c, bank: seconds * 1000, letters: letters.map((ch, i) => ({ ch, q: picks[i][pi], s: '' })), cur: 0 }
    return p
  })
  return { players, active: 0, phase: 'play', paused: false, revealed: false }
}

// Bir hamleden sonra sırayı kimin alacağını belirler: doğruda aynı oyuncu sürer, diğer durumlarda sıra rakibe geçer
function advance(g, keep) {
  const a = g.active, o = 1 - a
  const pa = g.players[a], po = g.players[o]
  const next = keep ? (canPlay(pa) ? a : canPlay(po) ? o : -1) : (canPlay(po) ? o : canPlay(pa) ? a : -1)
  if (next < 0) return { ...g, phase: 'end', revealed: false, paused: false }
  return { ...g, active: next, revealed: false }
}

function reducer(g, a) {
  switch (a.type) {
    case 'new': return a.game
    case 'tick': {
      if (g.phase !== 'play' || g.paused || g.revealed) return g
      const players = g.players.map((p, i) => (i === g.active ? { ...p, bank: Math.max(0, p.bank - a.dt) } : p))
      const ng = { ...g, players }
      return players[g.active].bank <= 0 ? advance(ng, false) : ng
    }
    case 'reveal': return { ...g, revealed: true }
    case 'pause': return { ...g, paused: !g.paused }
    case 'addTime': return { ...g, players: g.players.map((p, i) => (i === g.active ? { ...p, bank: p.bank + a.ms } : p)) }
    case 'end': return { ...g, phase: 'end', revealed: false, paused: false }
    case 'mark': {
      const p = g.players[g.active], i = p.cur
      const np = { ...p, letters: p.letters.map((l, k) => (k === i ? { ...l, s: a.res } : l)) }
      np.cur = nextIdx(np, i)
      return advance({ ...g, players: g.players.map((x, k) => (k === g.active ? np : x)) }, a.res === 'ok')
    }
    default: return g
  }
}

const fmt = ms => { const s = Math.ceil(ms / 1000); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') }
const count = (p, s) => p.letters.filter(l => l.s === s).length

function Board({ p, active }) {
  const n = p.letters.length, C = 160, R = 134
  return (
    <div className={'pp-board' + (active ? ' active' : '')} style={{ '--pc': p.color }}>
      <svg viewBox="0 0 320 320" role="img" aria-label={p.name}>
        {p.letters.map((l, i) => {
          const a = -Math.PI / 2 + (i * 2 * Math.PI) / n, x = C + R * Math.cos(a), y = C + R * Math.sin(a), cur = active && i === p.cur
          return (
            <g key={l.ch} className={'pp-l ' + (l.s || 'new') + (cur ? ' cur' : '')}>
              <circle cx={x} cy={y} r={cur ? 17 : 13} />
              <text x={x} y={y + 1}>{l.ch}</text>
            </g>
          )
        })}
        <text x={C} y={C - 8} className="pp-time">{fmt(p.bank)}</text>
        <text x={C} y={C + 30} className="pp-name">{p.name}</text>
        <text x={C} y={C + 58} className="pp-score">✅ {count(p, 'ok')}   ❌ {count(p, 'bad')}</text>
      </svg>
    </div>
  )
}

export default function Pasaparola({ onHome }) {
  const [stage, setStage] = useState('setup')   // setup | game
  const [secs, setSecs] = useState(150)
  const [err, setErr] = useState('')
  const [g, dispatch] = useReducer(reducer, null)
  const gRef = useRef(null); gRef.current = g
  const showBtn = useRef(null), okBtn = useRef(null)

  useEffect(() => { refreshContent() }, [])
  // TV: kurulum açılınca ilk satıra odaklan
  useEffect(() => {
    if (stage !== 'setup') return
    const t = setTimeout(() => document.querySelector('.pl-setup [data-nav]')?.focus(), 60)
    return () => clearTimeout(t)
  }, [stage])

  // Saat: yalnızca sırası gelen oyuncunun süresi, duraklatılmamış ve cevap gösterilmemişken akar
  useEffect(() => {
    if (stage !== 'game') return
    let last = Date.now()
    const id = setInterval(() => {
      const now = Date.now(), dt = Math.min(1000, now - last); last = now
      const cur = gRef.current
      if (cur && cur.phase === 'play' && !cur.paused && !cur.revealed) dispatch({ type: 'tick', dt })
    }, 100)
    return () => clearInterval(id)
  }, [stage])

  // Odak: yeni harfte "Cevabı Göster"e, cevap görününce "Doğru"ya
  const key = g ? `${g.active}-${g.players[g.active].cur}-${g.revealed}-${g.phase}` : ''
  useEffect(() => {
    if (stage !== 'game' || !g || g.phase !== 'play') return
    const t = setTimeout(() => (g.revealed ? okBtn.current : showBtn.current)?.focus(), 30)
    return () => clearTimeout(t)
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  function start() {
    const pool = getContent().pasa || []
    const game = buildGame(pool, secs)
    if (!game) { setErr('Pasaparola için soru yok. Admin panelinden “Pasaparola · Sorular” sekmesine soru ekle.'); return }
    setErr(''); dispatch({ type: 'new', game }); setStage('game')
  }

  const nav = <Navbar onHome={onHome} center={stage === 'game' ? <div className="nav-game-badge">🔤 Pasaparola</div> : null} />

  if (stage === 'setup') {
    const pool = getContent().pasa || []
    const letters = PASA_LETTERS.filter(l => pool.some(q => q.letter === l))
    return (
      <>
        {nav}
        <div className="screen screen-lq" onKeyDown={navKeys}>
          {err && <div className="lq-err">{err}</div>}
          <div className="lq-card pl-setup">
            <h3>🔤 Pasaparola kur</h3>
            <p>İki oyuncu ya da takım yarışır: doğru bilene sıra devam eder, yanlışta ve pasta sıra rakibe geçer. Cevapları oyuncular sesli söyler, sen Doğru / Yanlış / Pas dersin.</p>
            <SetRow label="Süre (oyuncu başına)" value={fmt(secs * 1000)}
              onLeft={() => setSecs(s => Math.max(30, s - 10))} onRight={() => setSecs(s => Math.min(600, s + 10))} />
            <div className="lq-info" style={{ fontSize: 12 }}>
              {letters.length ? `${letters.length} harf için soru var${letters.length < 29 ? ' (sorusu olmayan harfler halkaya girmez)' : ''}.` : 'Henüz soru yok — admin panelinden ekle.'}
            </div>
            <button className="lq-btn lq-btn-primary" data-nav onClick={start} style={{ marginTop: 10 }}>Oyunu Başlat</button>
          </div>
        </div>
      </>
    )
  }

  const p = g.players[g.active]
  const L = g.phase === 'play' ? p.letters[p.cur] : null

  if (g.phase === 'end') {
    const res = g.players.map(x => ({ ...x, ok: count(x, 'ok'), bad: count(x, 'bad') })).sort((a, b) => b.ok - a.ok)
    const tie = res[0].ok === res[1].ok
    return (
      <>
        {nav}
        <div className="screen screen-lq" onKeyDown={navKeys}>
          <div style={{ textAlign: 'center', marginBottom: 20 }}>
            <div style={{ fontSize: 64, marginBottom: 8 }}>🏆</div>
            <div className="end-title">{tie ? 'Berabere!' : `${res[0].name} Kazandı! 🎉`}</div>
          </div>
          {res.map((x, i) => (
            <div className={'lq-score-row' + (i === 0 && !tie ? ' first' : '')} key={x.name} style={{ maxWidth: 460 }}>
              <span style={{ flex: 1, fontSize: 16, fontWeight: 800, textAlign: 'left' }}>{x.name}</span>
              <span style={{ fontSize: 15 }}>✅ {x.ok} · ❌ {x.bad} · ⏱ {fmt(x.bank)}</span>
            </div>
          ))}
          <div className="lq-action-row" style={{ maxWidth: 460, marginTop: 16 }}>
            <button className="lq-btn lq-btn-primary" autoFocus onClick={start}>Tekrar Oyna</button>
            <button className="lq-btn lq-btn-outline" onClick={() => { setStage('setup') }}>Ayarlar</button>
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      {nav}
      <div className="screen pp-screen" onKeyDown={navKeys}>
        <div className="pp-boards">
          {g.players.map((x, i) => <Board key={i} p={x} active={g.active === i} />)}
        </div>
        <div className="pp-qcard" style={{ '--pc': p.color }}>
          <div className="pp-qhead"><span className="pp-letter">{L.ch}</span><span>{L.q.type === 'içerir' ? 'harfini içerir' : 'ile başlar'}</span><span className="pp-turn">{p.name}</span></div>
          <div className="pp-qtext">{L.q.q}</div>
          {g.revealed && <div className="pp-answer">Cevap: <b>{L.q.answer}</b></div>}
          {g.paused && <div className="pp-paused">⏸ Duraklatıldı</div>}
        </div>
        <div className="lq-action-row pp-actions">
          <button ref={showBtn} className="lq-btn lq-btn-outline" disabled={g.revealed} onClick={() => dispatch({ type: 'reveal' })}>👁 Cevabı Göster</button>
          <button ref={okBtn} className="lq-btn lq-btn-primary" onClick={() => dispatch({ type: 'mark', res: 'ok' })}>✅ Doğru</button>
          <button className="lq-btn pp-bad" onClick={() => dispatch({ type: 'mark', res: 'bad' })}>❌ Yanlış</button>
          <button className="lq-btn lq-btn-outline" onClick={() => dispatch({ type: 'mark', res: 'pass' })}>⏭ Pas</button>
        </div>
        <div className="lq-action-row pp-actions pp-actions2">
          <button className="lq-btn lq-btn-outline" onClick={() => dispatch({ type: 'pause' })}>{g.paused ? '▶ Devam' : '⏸ Duraklat'}</button>
          <button className="lq-btn lq-btn-outline" onClick={() => dispatch({ type: 'addTime', ms: 10000 })}>+10 sn</button>
          <button className="lq-btn lq-btn-outline" onClick={() => dispatch({ type: 'end' })}>🏁 Bitir</button>
        </div>
      </div>
    </>
  )
}
