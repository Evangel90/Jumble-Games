import { useEffect } from 'react'
import '../lobby/lobby.css'

/** The rules of all three games, in plain words. Used on the title screen and from the in-game menu. */
const GAMES = [
  {
    n: 1,
    name: 'Trapdoor Floor',
    who: '8 players · 4 go through',
    text: 'Pick one of 32 tiles. Some hide trapdoors, and nobody can see which: the floor is encrypted on-chain. Land on one and you drop. The floor gets more dangerous every round: new hidden trapdoors are added each round (about 1 tile in 8, rising to 1 in 4 from round 3), even under tiles that held before. If too many fall, a wheel driven by encrypted randomness gives a second chance.',
  },
  {
    n: 2,
    name: 'Hidden Path',
    who: '4 players · 2 go through',
    text: 'Cross five rows of pillars. Only two pillars in each row hold, side by side, and that pair drifts from row to row. Your column stays encrypted, so rivals see how far you got but never where you stepped. Miss, and you alone learn which side the path is on. One private scan per game tests a pillar for your eyes only. First two across go through; after 10 rounds, the furthest.',
  },
  {
    n: 3,
    name: 'Cover Duel',
    who: 'The final · 2 players',
    text: 'Three covers and three lives each. Every round both finalists seal a cover to hide behind and a cover to shoot at, at the same time; then both stand and fire. A shot at the right cover costs a life. From round 5 a cover on each side comes down. Three hits and you are out; after 8 rounds more lives wins.',
  },
]

export function HowTo({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal aria-label="How to play" onClick={(e) => e.stopPropagation()}>
        <div className="fo-panel-head">
          <span className="kicker">How to play</span>
          <button className="link" onClick={onClose}>
            Close ✕
          </button>
        </div>
        <div className="games">
          {GAMES.map((g) => (
            <div key={g.n} className="game-card">
              <div className="game-n">GAME {g.n}</div>
              <div className="game-name">{g.name}</div>
              <div className="game-who">{g.who}</div>
              <p>{g.text}</p>
            </div>
          ))}
        </div>
        <p className="fine">
          <b>Why it's fair:</b> the floor and the path are fixed and encrypted with Zama's FHE before anyone moves, and the finalists' moves stay
          sealed until both are in. Everything is computed on while still encrypted, and results are decrypted with signed proofs the contract checks.
        </p>
      </div>
    </div>
  )
}
