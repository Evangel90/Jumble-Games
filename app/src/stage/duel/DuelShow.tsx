import { useEffect } from 'react'
import { flush, hush, preloadVoice, say } from '../../audio/commentary'
import { score } from '../../audio/score'
import type { Phase } from '../trapdoor/round'
import { CAST, ME } from '../trapdoor/round'
import { BREAK_ROUND, FIRE_AT, IMPACT_AT, ROUND_CAP, opponentOf, useDuel, type DuelPhase } from './duel'

const MUSIC: Record<DuelPhase, Phase> = {
  loading: 'loading',
  intro: 'intro',
  choosing: 'choosing',
  stepping: 'stepping',
  checking: 'blackout',
  reveal: 'reveal',
  results: 'rescue',
}

/** Music cues and commentary for the final, driven by the duel director. */
export function DuelShow() {
  useEffect(() => {
    const timers: number[] = []
    const later = (s: number, fn: () => void) => timers.push(window.setTimeout(fn, s * 1000))
    const clearAll = () => {
      while (timers.length) clearTimeout(timers.pop())
    }
    let countdown = 0
    const who = (seat: number) => ({ name: CAST[seat].name, id: CAST[seat].id })

    const chatter = (seconds: number) => {
      const end = performance.now() / 1000 + seconds
      let co = true
      let misses = 0
      const next = () => {
        const left = end - performance.now() / 1000
        const d = say(co ? 'p3checkCo' : 'p3checkLead', {}, { deadline: left - 0.4, maxWait: 6 })
        co = !co
        if (d === 0) {
          if (++misses < 2) next()
          return
        }
        misses = 0
        later(d + 0.4, next)
      }
      next()
    }

    const s0 = useDuel.getState()
    score.setPhase(MUSIC[s0.phase], s0.phaseLength)

    const unsub = useDuel.subscribe((s, prev) => {
      // The clock ran out on you: say so before anything else.
      // (A beat later: the round usually moves on in the same instant, and a phase change drops queued lines.)
      if (s.timedOut && !prev.timedOut) window.setTimeout(() => say(s.timedOut === 'kept' ? 'youTimeUpKept' : 'youTimeUpPicked', {}, { maxWait: 2 }), 60)
      if (s.phase === prev.phase) {
        if (s.phase === 'choosing') {
          s.locked.forEach((l, seat) => {
            if (l && !prev.locked[seat]) score.tick('seal')
          })
          if ((s.myHide !== prev.myHide && s.myHide !== null) || (s.myShot !== prev.myShot && s.myShot !== null)) score.tick('pick')
        }
        return
      }
      clearAll()
      clearInterval(countdown)
      if (prev.phase === 'intro' && performance.now() / 1000 - prev.phaseAt < prev.phaseLength - 0.5) hush()
      else flush()
      const final = s.phase === 'results' && s.champion !== null
      score.setPhase(final ? 'results' : MUSIC[s.phase], s.phaseLength)
      const playing = s.finalists.includes(ME)
      switch (s.phase) {
        case 'intro':
          if (s.phaseLength > 6)
            later(0.8, () => {
              say('p3intro')
              say('p3introCo', {}, { maxWait: 10 })
            })
          break
        case 'choosing': {
          if (s.sudden) say('p3sudden', {}, { maxWait: 3 })
          else if (s.round === BREAK_ROUND) {
            say('p3break', {}, { maxWait: 3 })
            say('p3breakCo', {}, { maxWait: 9 })
          } else if (s.round === ROUND_CAP) say('p3last', {}, { maxWait: 3 })
          else say(playing ? 'p3you' : 'p3watch', {}, { maxWait: 4 })
          if (s.round <= 2) say('p3teaseCo', {}, { maxWait: 9 })
          let saidTen = false
          countdown = window.setInterval(() => {
            const st = useDuel.getState()
            const left = st.phaseLength - (performance.now() / 1000 - st.phaseAt)
            if (left <= 10.5 && !saidTen && playing && !st.locked[ME]) {
              saidTen = true
              say('tenSeconds', {}, { maxWait: 1.5 })
            }
            if (left <= 10 && left > 0 && playing && !st.locked[ME]) score.tick('count')
          }, 1000)
          break
        }
        case 'stepping':
          if (!s.timedOut) say('p3sealed', {}, { maxWait: 2 })
          break
        case 'checking':
          later(0.3, () => chatter(s.phaseLength - 0.6))
          break
        case 'reveal': {
          const v = s.verdict!
          const [a, b] = s.finalists
          preloadVoice(s.finalists.flatMap((r) => ['cd.hit.1', 'cd.hit.2', 'p3.champ'].map((k) => `${k}.${CAST[r].id}`)))
          score.drumroll(FIRE_AT - 0.1)
          later(FIRE_AT, () => score.tick('seal'))
          later(IMPACT_AT, () => {
            const both = v.hit[a] && v.hit[b]
            const none = !v.hit[a] && !v.hit[b]
            if (playing) score[v.hit[ME] ? 'fall' : 'survive'](!none)
            else score.survive(false)
            if (both) say('p3both', {}, { maxWait: 1.2 })
            else if (none) say('p3miss', {}, { maxWait: 1.2 })
            else if (playing) say(v.hit[ME] ? 'p3youStruck' : 'p3youHit', {}, { maxWait: 1.2 })
            else say('p3hit', who(opponentOf(s, v.hit[a] ? a : b)), { maxWait: 1.2 })
          })
          break
        }
        case 'results':
          if (final) {
            later(0.6, () => {
              say(s.ending === 'knockout' ? 'p3knockout' : s.ending === 'coin' ? 'p3coin' : s.ending === 'sudden' ? 'p3suddenWin' : 'p3cap')
              if (s.champion === ME) say('p3youChamp', {}, { maxWait: 10 })
              else {
                say('p3champ', who(s.champion!), { maxWait: 10 })
                if (playing) say('p3youLose', {}, { maxWait: 12 })
              }
              say('p3champCo', {}, { maxWait: 16 })
            })
          } else {
            later(0.5, () => say('p3results', {}, { deadline: s.phaseLength - 0.5, maxWait: 3 }))
          }
          break
      }
    })
    return () => {
      unsub()
      clearAll()
      clearInterval(countdown)
    }
  }, [])
  return null
}
