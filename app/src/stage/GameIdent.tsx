import { useEffect, useRef, useState } from 'react'
import type { GameNo } from './show'
import './onair.css'

/**
 * The broadcast ident between games: a colour wipe with the game's title, covering the set
 * change while the next stage builds underneath.
 */
const NAMES: Record<GameNo, { name: string; sub: string; color: string }> = {
  1: { name: 'TRAPDOOR FLOOR', sub: 'Game 1 · 8 players · 4 go through', color: '#ffd34d' },
  2: { name: 'HIDDEN PATH', sub: 'Game 2 · 4 players · 2 go through', color: '#38e1ff' },
  3: { name: 'MARBLES DUEL', sub: 'The final · 2 players · 1 champion', color: '#ff3d8b' },
}

export function GameIdent({ game, skipFirst = false }: { game: GameNo; skipFirst?: boolean }) {
  const [on, setOn] = useState(!skipFirst)
  const first = useRef(true)
  useEffect(() => {
    if (first.current && skipFirst) {
      first.current = false
      return
    }
    first.current = false
    setOn(true)
    const id = window.setTimeout(() => setOn(false), 2600)
    return () => clearTimeout(id)
  }, [game])
  if (!on) return null
  const g = NAMES[game]
  return (
    <div className="ident" key={game} style={{ ['--ident' as string]: g.color }} aria-live="polite">
      <div className="ident-band" />
      <div className="ident-text">
        <div className="ident-kicker">JUMBLE GAMES</div>
        <div className="ident-name">{g.name}</div>
        <div className="ident-sub">{g.sub}</div>
      </div>
    </div>
  )
}
