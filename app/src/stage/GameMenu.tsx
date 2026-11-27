import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { HowTo } from '../front/HowTo'
import { useNet } from '../chain/net'
import './onair.css'

/**
 * The in-game menu: resume, the rules, or leave the show for the title screen. Opened from the
 * ☰ button, Escape, or the browser's Back button (which would otherwise drop you out of the
 * show without asking).
 */
export const useGameMenu = create<{ open: boolean }>(() => ({ open: false }))

export function MenuButton() {
  return (
    <button className="sound" title="Menu (Esc)" aria-label="Open the menu" onClick={() => useGameMenu.setState({ open: true })}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 7h16M4 12h16M4 17h16" />
      </svg>
      <span className="lbl">Menu</span>
    </button>
  )
}

/** Back to the title. A fresh page load: every show timer and chain poller stops with it. */
function quit() {
  if (useNet.getState().mode === 'online') useNet.getState().leave()
  window.location.href = window.location.pathname
}

export function GameMenu() {
  const open = useGameMenu((s) => s.open)
  const [rules, setRules] = useState(false)
  const net = useNet()
  const online = net.mode === 'online' && net.roomId !== null

  useEffect(() => {
    // One history entry for the show, so Back opens this menu instead of leaving.
    window.history.pushState({ show: true }, '')
    const onPop = () => {
      window.history.pushState({ show: true }, '')
      useGameMenu.setState({ open: true })
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || rules) return // the rules sheet closes itself
      useGameMenu.setState((s) => ({ open: !s.open }))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [rules])

  if (rules) return <HowTo onClose={() => setRules(false)} />
  if (!open) return null
  const close = () => useGameMenu.setState({ open: false })
  return (
    <div className="sheet-backdrop" onClick={close}>
      <div className="sheet game-menu" role="dialog" aria-modal aria-label="Menu" onClick={(e) => e.stopPropagation()}>
        <div className="fo-panel-head">
          <span className="kicker">{online ? `Online · room #${String(net.roomId)}` : 'Practice'}</span>
          <button className="link" onClick={close}>
            Close ✕
          </button>
        </div>
        <button className="menu-btn primary" autoFocus onClick={close}>
          <span className="menu-label">Back to the show</span>
          <span className="menu-note">The show keeps running while this menu is open</span>
        </button>
        <button className="menu-btn" onClick={() => setRules(true)}>
          <span className="menu-label">How to play</span>
        </button>
        <button className="menu-btn danger" onClick={quit}>
          <span className="menu-label">{online ? 'Leave the show' : 'Quit to title'}</span>
          <span className="menu-note">
            {online
              ? `Your seat stays yours: missed moves are made for you when the timer runs out. Rejoin with room #${String(net.roomId)}.`
              : 'This practice show ends. You can pick a contestant and start a new one.'}
          </span>
        </button>
      </div>
    </div>
  )
}
