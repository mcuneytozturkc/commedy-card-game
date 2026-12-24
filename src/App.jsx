import { useState, useEffect, useRef } from 'react'
import Home from './components/Home.jsx'
import CardGame from './components/CardGame.jsx'
import ModeSelect from './components/ModeSelect.jsx'
import SubmitQr from './components/SubmitQr.jsx'
import LogoQuiz from './components/LogoQuiz.jsx'
import OkNok from './components/OkNok.jsx'
import Playlist from './components/Playlist.jsx'
import SplashScreen from './components/SplashScreen.jsx'
import { refreshContent } from './content.js'

// Splash yalnızca oturumun ilk açılışında gösterilir (komedi.html'den Geri ile dönünce tekrar çıkmaz)
function splashSeen() {
  try { return sessionStorage.getItem('ys_splash') === '1' } catch { return false }
}
function markSplashSeen() {
  try { sessionStorage.setItem('ys_splash', '1') } catch { /* yoksay */ }
}

export default function App() {
  const [splash, setSplash] = useState(() => !splashSeen())
  // QR ile gelen oyuncu: ?logo=KOD ya da ?oknok=KOD → doğrudan ilgili oyunun katılma ekranı
  const [view, setView] = useState(() => {
    try {
      const sp = new URLSearchParams(window.location.search)
      for (const [param, name] of [['logo', 'logoquiz'], ['oknok', 'oknok'], ['pl', 'playlist']]) {
        const code = sp.get(param)
        if (code && /^[A-Za-z0-9]{6}$/.test(code)) {
          window.history.replaceState(null, '', window.location.pathname)
          return { name, joinCode: code.toUpperCase() }
        }
      }
    } catch { /* yoksay */ }
    return { name: 'home' }
  })

  // Oyun içeriğini (kartlar, sorular, logolar) Firebase'den yenile; olmazsa önbellek/gömülü liste kullanılır
  useEffect(() => { refreshContent() }, [])

  // Android TV Geri tuşu = tarayıcı geçmişi. Geçmiş: [base, home, (oyun)]
  //  • oyundayken Geri → ana sayfa (oturum açıksa önce "çıkılsın mı?" sorulur)
  //  • ana sayfada Geri → "çıkmak için tekrar bas" uyarısı; 2 sn içinde ikinci basış uygulamadan çıkar
  const viewRef = useRef(view)
  viewRef.current = view
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [exitHint, setExitHint] = useState(false)
  const lastBackRef = useRef(0)
  useEffect(() => {
    try {
      if (!window.history.state?.ys) {
        const v = viewRef.current
        window.history.replaceState({ ys: 'base' }, '')
        window.history.pushState({ ys: 'home' }, '')
        if (v.name !== 'home') window.history.pushState({ ys: v.name }, '')
      }
    } catch { /* yoksay */ }
    const onPop = (e) => {
      const ys = e.state && e.state.ys
      const cur = viewRef.current
      if (ys === 'base') {
        // ana sayfadan Geri
        const now = Date.now()
        if (now - lastBackRef.current < 2200) { window.history.back(); return }
        lastBackRef.current = now
        window.history.pushState({ ys: 'home' }, '')
        setView({ name: 'home' })
        setExitHint(true)
        setTimeout(() => setExitHint(false), 2200)
        return
      }
      if (window.__ysActive && cur.name !== 'home') {
        // açık oyun oturumu varken yanlışlıkla çıkmayı önle
        window.history.pushState({ ys: cur.name }, '')
        setConfirmLeave(true)
        return
      }
      setView({ name: 'home' })
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  if (splash) {
    return <SplashScreen duration={2000} onDone={() => { markSplashSeen(); setSplash(false) }} />
  }

  const open = (v) => {
    window.history.pushState({ ys: v.name }, '')
    setView(v)
  }
  const goHome = () => {
    window.__ysActive = false
    if (window.history.state && window.history.state.ys) window.history.back()
    else setView({ name: 'home' })
  }
  // Mod seçiminden tek ekran oyuna geçerken geçmiş girdisini değiştir (Geri yine ana sayfaya götürsün)
  const replaceWith = (v) => {
    window.history.replaceState({ ys: v.name }, '')
    setView(v)
  }

  const screenEl = (() => {
    if (view.name === 'modeselect') {
      return (
        <ModeSelect
          gameId={view.gameId}
          onHome={goHome}
          onSingleScreen={() => replaceWith({ name: 'cardgame', gameId: view.gameId })}
        />
      )
    }
    if (view.name === 'cardgame') {
      return <CardGame key={view.gameId} gameId={view.gameId} onHome={goHome} />
    }
    if (view.name === 'logoquiz') {
      return <LogoQuiz key={view.joinCode || 'lq'} joinCode={view.joinCode} onHome={goHome} />
    }
    if (view.name === 'oknok') {
      return <OkNok key={view.joinCode || 'ok'} joinCode={view.joinCode} onHome={goHome} />
    }
    if (view.name === 'playlist') {
      return <Playlist key={(view.joinCode || 'pl') + (view.only || '')} joinCode={view.joinCode} only={view.only} onHome={goHome} />
    }
    if (view.name === 'submitqr') {
      return <SubmitQr onHome={goHome} />
    }
    return (
      <Home
        onOpenGame={(gameId) => open({ name: 'modeselect', gameId })}
        onOpenLogoQuiz={() => open({ name: 'logoquiz' })}
        onOpenOkNok={() => open({ name: 'oknok' })}
        onOpenPlaylist={(only) => open({ name: 'playlist', only })}
        onOpenSubmit={() => open({ name: 'submitqr' })}
      />
    )
  })()

  const leaveNow = () => { window.__ysActive = false; setConfirmLeave(false); if (window.history.state && window.history.state.ys && window.history.state.ys !== 'home') window.history.back(); else setView({ name: 'home' }) }
  return (
    <>
      {screenEl}
      {exitHint && <div className="ys-toast" role="status">Çıkmak için tekrar Geri'ye bas</div>}
      {confirmLeave && (
        <div className="ys-confirm" role="dialog" aria-modal="true" onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const b = [...e.currentTarget.querySelectorAll('button')]; const i = b.indexOf(document.activeElement); b[(i + 1) % b.length]?.focus() }
          else if (e.key === 'Escape' || e.key === 'Backspace') { e.preventDefault(); setConfirmLeave(false) }
        }}>
          <div className="ys-confirm-box">
            <h3>Oyundan çıkılsın mı?</h3>
            <p>Açık oyun oturumu var. Çıkarsan oyun ekranı kapanır.</p>
            <div className="ys-confirm-actions">
              <button className="lq-btn lq-btn-primary" autoFocus onClick={() => setConfirmLeave(false)}>Oyuna dön</button>
              <button className="lq-btn lq-btn-outline" onClick={leaveNow}>Çık</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
