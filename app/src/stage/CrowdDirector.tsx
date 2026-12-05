import { useEffect } from 'react'
import { score } from '../audio/score'
import { crowdReact, type CrowdKind } from './fx'
import { useShow } from './show'
import { ME, useRound } from './trapdoor/round'
import { MISS_HANG, PROWS, usePath } from './path/path'
import { IMPACT_AT, useDuel } from './duel/duel'

/**
 * Tells the crowd what just happened, in whichever game is on screen. The crowd shader
 * (Dome.tsx) turns each reaction into poses that ripple through the stands; applause and
 * ovations also get a clapping bed in the score.
 */
export function CrowdDirector() {
  useEffect(() => {
    const game = useShow.getState().game
    const timers: number[] = []
    const later = (s: number, fn: () => void) => timers.push(window.setTimeout(fn, s * 1000))
    const clearAll = () => {
      while (timers.length) clearTimeout(timers.pop())
    }
    const react = (kind: CrowdKind, s = 1) => {
      crowdReact(kind, s)
      if (kind === 'applause') score.applause(3.2, 0.6 * s)
      if (kind === 'ovation') score.applause(5, s)
    }
    const gasp = (at: number, s = 1) => {
      later(at, () => react('gasp', s))
      later(at + 1.4, () => react('murmur', 0.8 * s))
    }
    const finale = () => {
      react('ovation', 1)
      later(1.8, () => react('wave', 1))
    }
    const intro = () => {
      later(0.4, () => react('cheer', 0.8))
      later(2.2, () => react('wave', 1))
    }

    // Shared: phase → held tension, and the last ten seconds of every countdown.
    const tenseFor: Record<string, number> = { choosing: 0, stepping: 0.8, blackout: 1, checking: 1, reveal: 0.8, rescue: 0.6 }
    const onPhase = (phase: string) => {
      clearAll()
      crowdReact('tense', tenseFor[phase] ?? 0)
      if (phase === 'intro') intro()
    }
    const store = game === 3 ? useDuel : game === 2 ? usePath : useRound
    const count = window.setInterval(() => {
      const st = store.getState()
      if (st.phase !== 'choosing') return
      const left = st.phaseLength - (performance.now() / 1000 - st.phaseAt)
      if (left <= 10 && left > 0) crowdReact('tense', 0.6)
    }, 500)

    let unsub: () => void
    if (game === 1) {
      unsub = useRound.subscribe((s, prev) => {
        if (s.phase !== prev.phase) {
          onPhase(s.phase)
          if (s.phase === 'results') {
            if (s.advancing) finale()
            else react('applause')
          }
        }
        if (s.phase === 'reveal' && s.revealed !== prev.revealed && s.revealed > 0) {
          const seat = s.revealOrder[s.revealed - 1]
          if (s.survived[seat]) react('cheer', seat === ME ? 1 : 0.7)
          else if (s.hold) react('gasp', 0.5)
          else gasp(0.45) // lands on the drop
        }
        if (s.phase === 'rescue' && s.spun !== prev.spun && s.spun > 0) react('ovation', 0.8)
        if (s.phase === 'rescue' && s.dropped && !prev.dropped) gasp(0.42)
      })
    } else if (game === 2) {
      unsub = usePath.subscribe((s, prev) => {
        if (s.phase !== prev.phase) {
          onPhase(s.phase)
          if (s.phase === 'results') {
            if (s.advancing) finale()
            else react('applause', 0.8)
          }
        }
        if (s.phase === 'reveal' && s.revealed !== prev.revealed && s.revealed > 0) {
          const seat = s.revealOrder[s.revealed - 1]
          if (s.advanced[seat]) {
            if (s.row[seat] >= PROWS) react('ovation', 0.85)
            else react('cheer', seat === ME ? 1 : 0.7)
          } else gasp(MISS_HANG)
        }
      })
    } else {
      unsub = useDuel.subscribe((s, prev) => {
        if (s.phase !== prev.phase) {
          onPhase(s.phase)
          if (s.phase === 'reveal' && s.verdict) {
            // A hit brings the house down; two misses get a groan.
            const anyHit = Object.values(s.verdict.hit).some(Boolean)
            later(IMPACT_AT, () => (anyHit ? react('cheer', 1) : gasp(0, 0.9)))
          }
          if (s.phase === 'results') {
            if (s.champion !== null) finale()
            else react('applause', 0.8)
          }
        }
      })
    }
    // Mounted mid-show (a game change): pick up the current phase.
    onPhase(store.getState().phase)
    return () => {
      unsub()
      clearAll()
      clearInterval(count)
      crowdReact('tense', 0)
    }
  }, [])
  return null
}

