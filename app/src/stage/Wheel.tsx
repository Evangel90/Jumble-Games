import { useEffect, useState } from 'react'
import { CAST, ME, SPIN_LAND, SPIN_S, WHEEL_LEAD, useRound } from './trapdoor/round'
import { usePath } from './path/path'

/** Re-render every frame while `on` (the dial reads the clock). */
function useFrames(on: boolean) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!on) return
    let raf = 0
    const loop = () => {
      tick((n) => n + 1)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [on])
}

/**
 * The wheel itself, for any game: `pool` are the seats on it, `picks` the seats it lands on, in spin
 * order (one spin per pick; a seat that wins leaves the wheel), `t` the seconds since it came up.
 * The results are decided before it spins; it only shows them.
 */
export function WheelDial({
  title,
  sub,
  pool,
  picks,
  t,
  verb,
}: {
  title: string
  sub: string
  pool: number[]
  picks: number[]
  t: number
  /** What the winners do, singular and plural: ['stays', 'stay']. */
  verb: [string, string]
}) {
  const n = picks.length
  const i = Math.min(n - 1, Math.max(0, Math.floor((t - WHEEL_LEAD) / SPIN_S)))
  const spinAt = WHEEL_LEAD + i * SPIN_S
  const candidates = pool.filter((s) => !picks.slice(0, i).includes(s))
  const m = candidates.length
  const seg = 360 / m
  const k = candidates.indexOf(picks[i])
  const final = 360 * 6 - (k + 0.5) * seg + seg * 0.28 * Math.sin(i * 7 + k * 3)
  const p = Math.min(1, Math.max(0, (t - spinAt) / SPIN_LAND))
  const angle = (1 - Math.pow(1 - p, 3)) * final
  const landed = t >= spinAt + SPIN_LAND

  const R = 120
  const pt = (a: number, r = R) => {
    const rad = (a * Math.PI) / 180
    return `${150 + r * Math.sin(rad)} ${150 - r * Math.cos(rad)}`
  }
  const won = picks.filter((_, j) => t >= WHEEL_LEAD + j * SPIN_S + SPIN_LAND)

  return (
    <div className="wheel">
      <div className="wheel-title">{title}</div>
      <div className="wheel-sub">{sub}</div>
      <svg viewBox="0 0 300 300" width="260" height="260" aria-label={title}>
        <g transform={`rotate(${angle} 150 150)`}>
          {candidates.map((s, j) => {
            const a0 = j * seg
            const a1 = (j + 1) * seg
            const mid = (a0 + a1) / 2
            const hit = landed && j === k
            const path = m === 1 ? undefined : `M150 150 L${pt(a0)} A${R} ${R} 0 ${seg > 180 ? 1 : 0} 1 ${pt(a1)} Z`
            return (
              <g key={s}>
                {path ? (
                  <path d={path} fill={CAST[s].color} opacity={hit ? 1 : 0.78} stroke={hit ? '#fff' : '#0b0d14'} strokeWidth={hit ? 5 : 2} />
                ) : (
                  <circle cx="150" cy="150" r={R} fill={CAST[s].color} />
                )}
                <text
                  x={150}
                  y={150 - R * 0.62}
                  transform={`rotate(${mid} 150 150)`}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  className="wheel-name"
                >
                  {s === ME ? 'YOU' : CAST[s].name.toUpperCase()}
                </text>
              </g>
            )
          })}
        </g>
        <circle cx="150" cy="150" r="20" fill="#0b0d14" stroke="#ffd34d" strokeWidth="3" />
        <path d="M150 38 L138 12 L162 12 Z" fill="#ffd34d" stroke="#0b0d14" strokeWidth="2" />
      </svg>
      <div className="wheel-result">
        {won.length
          ? `${won.map((s) => (s === ME ? 'You' : CAST[s].name)).join(' · ')} ${won.length === 1 && won[0] !== ME ? verb[0] : verb[1]}`
          : 'Spinning…'}
      </div>
    </div>
  )
}

/** Game 1: the second-chance wheel (D30), Zama randomness decrypted with the verdict. */
export function Wheel() {
  const st = useRound()
  const on = st.phase === 'rescue'
  useFrames(on)
  if (!on || !st.rescued.length) return null
  const n = st.rescued.length
  return (
    <WheelDial
      title="Second chance wheel"
      sub={`${n} place${n > 1 ? 's' : ''} · Zama encrypted randomness`}
      pool={st.revealOrder.filter((s) => st.inRound[s] && !st.survived[s])}
      picks={st.rescued}
      t={performance.now() / 1000 - st.phaseAt}
      verb={['stays', 'stay']}
    />
  )
}

/** Game 2: the same wheel settles a tie for a place in the final (D56). */
export function PathWheel() {
  const st = usePath()
  const on = !!st.draw && !st.advancing
  useFrames(on)
  if (!on || !st.draw) return null
  const n = st.draw.won.length
  return (
    <WheelDial
      title="Tie-break wheel"
      sub={`${n === 1 ? 'the last place' : `${n} places`} in the final · Zama encrypted randomness`}
      pool={st.draw.tied}
      picks={st.draw.won}
      t={performance.now() / 1000 - st.draw.at}
      verb={['goes through', 'go through']}
    />
  )
}
