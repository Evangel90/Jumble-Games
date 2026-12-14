import { useEffect, useRef } from 'react'
import { ADDR } from '../chain/config'
import { addressUrl, txUrl, useLedger } from '../chain/ledger'

const CONTRACTS: [string, string][] = [
  ['Tournament', ADDR.tournament],
  ['Trapdoor Floor', ADDR.floor],
  ['Hidden Path', ADDR.path],
  ['Cover Duel', ADDR.duel],
  ...(ADDR.cup ? ([['Jumble Cup (prize)', ADDR.cup]] as [string, string][]) : []),
]
const short = (h: string) => `${h.slice(0, 8)}…${h.slice(-6)}`

/**
 * The end credits: every transaction of this room, each a link to Sepolia's explorer, rolling
 * slowly up beside the prize-giving. It stops rolling the moment you touch it, so a link is
 * never a moving target. A game played alone in the browser has nothing on chain, and says so.
 */
export function Credits() {
  const roomId = useLedger((s) => s.roomId)
  const list = useLedger((s) => s.list)
  const box = useRef<HTMLDivElement>(null)
  const hands = useRef({ off: false, over: false })
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    let y = 0
    const started = last + 2500
    const tick = (now: number) => {
      const el = box.current
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      if (el && !hands.current.off && !hands.current.over && now > started) {
        y = Math.min(el.scrollHeight - el.clientHeight, y + dt * 26)
        el.scrollTop = y
      } else if (el) y = el.scrollTop
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  const stop = () => void (hands.current.off = true)
  // Only an online room has a ledger.
  const live = roomId !== null
  return (
    <aside className="credits" aria-label="Verify this game on Sepolia">
      <div className="credits-head">
        <b>Verify on Sepolia</b>
        {live ? (
          <span>
            Room {String(roomId)} · {list.length} transaction{list.length === 1 ? '' : 's'}
          </span>
        ) : (
          <span>Practice game</span>
        )}
      </div>
      <div
        className="credits-roll"
        ref={box}
        onWheel={stop}
        onTouchStart={stop}
        onPointerDown={stop}
        onPointerEnter={() => void (hands.current.over = true)}
        onPointerLeave={() => void (hands.current.over = false)}
      >
        {live ? (
          <>
            <p className="credits-note">Every move, check and reveal of this game is a transaction on Sepolia. Open any of them to check it.</p>
            <ol>
              {list.map((t, i) => (
                <li key={t.tx}>
                  <span className="credits-n">{i + 1}</span>
                  <span className="credits-what">
                    <em>{t.game}</em>
                    {t.what}
                  </span>
                  <a href={txUrl(t.tx)} target="_blank" rel="noopener noreferrer" title={`${t.tx} (block ${t.block})`}>
                    {short(t.tx)}
                  </a>
                </li>
              ))}
            </ol>
            {!list.length && <p className="credits-note">Reading the room's transactions…</p>}
          </>
        ) : (
          <p className="credits-note">
            This game was played alone in your browser: the encryption and the chain were simulated, and nothing was sent to Sepolia. Play online and every move appears
            here as a transaction anyone can check.
          </p>
        )}
        <div className="credits-sub">The contracts</div>
        <ul>
          {CONTRACTS.map(([name, address]) => (
            <li key={name}>
              <span className="credits-what">{name}</span>
              <a href={addressUrl(address)} target="_blank" rel="noopener noreferrer" title={address}>
                {short(address)}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  )
}
