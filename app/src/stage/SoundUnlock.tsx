import { useEffect, useState } from 'react'
import { score } from '../audio/score'
import './onair.css'

/**
 * Browsers only allow sound after a tap or key press. When the show starts without one (a
 * refresh mid-game drops you straight back in), say so, and start the sound on the first input.
 */
export function SoundUnlock() {
  const [on, setOn] = useState(!score.started)
  useEffect(() => {
    if (score.started) return
    const go = () => {
      void score
        .start()
        .then(() => score.setPhase('choosing', 0))
        .catch(() => {})
        .finally(() => setOn(false))
    }
    window.addEventListener('pointerdown', go, { once: true })
    window.addEventListener('keydown', go, { once: true })
    return () => {
      window.removeEventListener('pointerdown', go)
      window.removeEventListener('keydown', go)
    }
  }, [])
  if (!on) return null
  return (
    <div className="sound-unlock" aria-live="polite">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
        <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
        <path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      Tap anywhere for sound
    </div>
  )
}
