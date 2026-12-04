import { useEffect, useRef, useState } from 'react'
import { shareApp, rateApp, storeUrl } from '../storeLinks.js'

export const FEEDBACK_EMAIL = 'mcuneytozturkc@gmail.com'

const STEPS = [
  {
    emoji: '📺',
    title: 'Oyunu seç, telefonları bağla',
    text: 'Televizyonda bir oyun seç ve oturum aç. Ekrandaki QR kodu telefonla okut ya da kodu elle gir. Herkes kendi telefonundan katılır.',
  },
  {
    emoji: '🃏',
    title: 'Kart çekilir, sahne senin',
    text: 'Ekranda bir kart çıkar. Sırası gelen oyuncu karta uygun komik ya da yaratıcı bir şey söyler veya yapar.',
  },
  {
    emoji: '🗳️',
    title: 'En komiği seç',
    text: 'Diğer oyuncular telefonlarından en komik olanı seçer. Kimse kendine oy veremez. İki kişilik oyunda sunucu karar verir.',
  },
  {
    emoji: '🏆',
    title: 'Puan kazan',
    text: 'En çok oyu alan puanı alır. Kartlar bitince en çok puanı olan kazanır. Logo Bilmece ve Ok mu Nok mu? da aynı şekilde telefonlarla oynanır.',
  },
]

export default function HowTo({ onClose }) {
  const [i, setI] = useState(0)
  const nextRef = useRef(null)
  const [shareMsg, setShareMsg] = useState('')
  const last = i === STEPS.length - 1
  const s = STEPS[i]

  // Her adımda ana düğmeye odaklan: kumandada OK ile ilerlenir
  useEffect(() => { nextRef.current?.focus() }, [i])

  async function onShare() {
    const r = await shareApp()
    if (r === 'copied') setShareMsg('Bağlantı kopyalandı')
    else if (r === 'manual') setShareMsg(storeUrl())
    else setShareMsg('')
  }

  function onKey(e) {
    if (e.key === 'ArrowRight') { e.preventDefault(); if (!last) setI(i + 1) }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); if (i > 0) setI(i - 1) }
    else if (e.key === 'Escape' || e.key === 'Backspace') { e.preventDefault(); onClose() }
  }

  return (
    <div className="modal-back" onClick={onClose} onKeyDown={onKey} role="dialog" aria-modal="true" aria-label="Nasıl oynanır">
      <div className="modal-box howto-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">❓ Nasıl oynanır?</div>
        <div className="howto-step">
          <div className="howto-emoji">{s.emoji}</div>
          <div className="howto-step-title">{s.title}</div>
          <div className="howto-step-text">{s.text}</div>
        </div>
        <div className="howto-dots" aria-hidden="true">
          {STEPS.map((_, k) => <span key={k} className={'howto-dot' + (k === i ? ' on' : '')} />)}
        </div>
        {last && (
          <div className="howto-feedback">
            Önerin ya da sorun mu var? Bize yaz:{' '}
            <a href={'mailto:' + FEEDBACK_EMAIL + '?subject=Yusuf%20Show%20geri%20bildirim'}>{FEEDBACK_EMAIL}</a>
          </div>
        )}
        {last && (
          <div className="howto-actions howto-app">
            <button className="btn-secondary" onClick={onShare}>📤 Uygulamayı paylaş</button>
            <button className="btn-secondary" onClick={rateApp}>⭐ Puanla</button>
          </div>
        )}
        {last && shareMsg && <div className="howto-feedback howto-sharemsg">{shareMsg}</div>}
        <div className="howto-actions">
          {i > 0 && <button className="btn-secondary" onClick={() => setI(i - 1)}>← Geri</button>}
          <button ref={nextRef} className="btn-primary" onClick={() => (last ? onClose() : setI(i + 1))}>
            {last ? 'Başlayalım!' : 'İleri →'}
          </button>
          {!last && <button className="btn-secondary" onClick={onClose}>Atla</button>}
        </div>
        <div className="howto-hint">{i + 1} / {STEPS.length}</div>
      </div>
    </div>
  )
}
