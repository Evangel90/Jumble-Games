import { useEffect, useState } from 'react'
import { CAST, ME, SPIN_LAND, SPIN_S, WHEEL_LEAD, useRound } from './trapdoor/round'

/**
 * The second-chance wheel (D30). Its results are already decided: in the real game they are
 * Zama randomness drawn inside the contract and decrypted in the same batch as the verdict.
 * The spin only shows them.
 */
export function Wheel() {
  const st = useRound()
  const [, tick] = useState(0)
  const on = st.phase === 'rescue'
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
  if (!on || !st.rescued.length) return null

  const t = performance.now() / 1000 - st.phaseAt
  const n = st.rescued.length
  const fallers = st.revealOrder.filter((s) => st.inRound[s] && !st.survived[s])
  const i = Math.min(n - 1, Math.max(0, Math.floor((t - WHEEL_LEAD) / SPIN_S)))
  const spinAt = WHEEL_LEAD + i * SPIN_S
  const candidates = fallers.filter((s) => !st.rescued.slice(0, i).includes(s))
  const m = candidates.length
  const seg = 360 / m
  const k = candidates.indexOf(st.rescued[i])
  const final = 360 * 6 - (k + 0.5) * seg + seg * 0.28 * Math.sin(i * 7 + k * 3)
  const p = Math.min(1, Math.max(0, (t - spinAt) / SPIN_LAND))
  const angle = (1 - Math.pow(1 - p, 3)) * final
  const landed = t >= spinAt + SPIN_LAND

  const R = 120
  const pt = (a: number, r = R) => {
    const rad = (a * Math.PI) / 180
    return `${150 + r * Math.sin(rad)} ${150 - r * Math.cos(rad)}`
  }
  const won = st.rescued.slice(0, st.spun)

  return (
    <div className="wheel">
      <div className="wheel-title">Second chance wheel</div>
      <div className="wheel-sub">
        {n} place{n > 1 ? 's' : ''} · Zama encrypted randomness
      </div>
      <svg viewBox="0 0 300 300" width="260" height="260" aria-label="Second chance wheel">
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
        {won.length ? won.map((s) => (s === ME ? 'You' : CAST[s].name)).join(' · ') + ' stay' + (won.length === 1 && won[0] !== ME ? 's' : '') : 'Spinning…'}
      </div>
    </div>
  )
}
