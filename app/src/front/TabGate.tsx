import { takeOver, useTabLock } from '../chain/tabLock'
import { useNet } from '../chain/net'
import '../lobby/lobby.css'

/** Shown over everything when this game key is being played in another tab. */
export function TabGate() {
  const state = useTabLock((s) => s.state)
  const room = useNet((s) => s.roomId)
  if (state !== 'elsewhere' && state !== 'taken') return null
  return (
    <div className="sheet-backdrop tab-gate" role="alertdialog" aria-modal aria-label="Open in another tab">
      <div className="sheet game-menu">
        <span className="kicker">One tab per player</span>
        <h3 className="gate-title">{state === 'taken' ? 'You moved to another tab' : 'Your game is open in another tab'}</h3>
        <p className="fine">
          {state === 'taken'
            ? 'This game wallet is now playing in a different tab, so this one has stopped to keep your moves from clashing.'
            : 'Only one tab can play with this game wallet at a time, so your moves never clash.'}
          {room !== null && ` Room #${String(room)}.`}
        </p>
        <button className="menu-btn primary" onClick={() => void takeOver()}>
          <span className="menu-label">Play here instead</span>
          <span className="menu-note">The other tab stops</span>
        </button>
      </div>
    </div>
  )
}
