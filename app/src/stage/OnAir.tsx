import { useEffect, useState } from 'react'
import { onAir } from './broadcast'
import { useShow } from './show'
import './onair.css'

/**
 * Broadcast lower thirds, keyed off the shot on air: the host's name strap when he's on
 * camera, the line-up strap during "meet the players".
 */
const STRAPS: Record<string, (game: number) => { name: string; role: string }> = {
  host: () => ({ name: 'MAX', role: 'Your host · Jumble Games' }),
  players: (g) => ({ name: 'MEET THE PLAYERS', role: g === 1 ? '8 players · 4 go through' : g === 2 ? '4 players · 2 go through' : 'The final' }),
}

export function OnAir() {
  const game = useShow((s) => s.game)
  const [key, setKey] = useState('')
  useEffect(() => {
    const id = window.setInterval(() => setKey((k) => (k === onAir.key ? k : onAir.key)), 200)
    return () => clearInterval(id)
  }, [])
  const strap = STRAPS[key]?.(game)
  return (
    <div className="onair" aria-live="polite">
      {strap && (
        <div className="strap" key={key}>
          <div className="strap-name">{strap.name}</div>
          <div className="strap-role">{strap.role}</div>
        </div>
      )}
    </div>
  )
}
