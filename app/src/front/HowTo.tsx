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
    text: 'Cross five rows of pillars. Only a hidden path three pillars wide holds, drifting from row to row. Your column stays encrypted, so rivals see how far you got but never where you stepped. One private scan per game tests a pillar for your eyes only.',
  },
  {
    n: 3,
    name: 'Marbles Duel',
    who: 'The final · 2 players',
    text: 'Ten marbles each, in pouches nobody else can read. One hides 1–10 marbles, the other calls odd or even, and both moves are sealed at the same time. Right: take them. Wrong: pay them. Empty pouch loses; after 6 rounds the bigger pouch is champion.',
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
          <b>Why it's fair:</b> every hidden thing (the floor, the path, the pouches) is fixed and encrypted with Zama's FHE before anyone
          moves, and computed on while still encrypted. Results are decrypted with signed proofs the contract checks.
        </p>
      </div>
    </div>
  )
}
