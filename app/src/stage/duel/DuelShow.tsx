import { useEffect } from 'react'
import { flush, hush, preloadVoice, say } from '../../audio/commentary'
import { score } from '../../audio/score'
import type { Phase } from '../trapdoor/round'
import { CAST, ME } from '../trapdoor/round'
import { ROUND_CAP, TRANSFER_AT, VERDICT_AT, useDuel, type DuelPhase } from './duel'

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
      if (s.phase === prev.phase) {
        if (s.phase === 'choosing') {
          s.locked.forEach((l, seat) => {
            if (l && !prev.locked[seat]) score.tick('seal')
          })
          if (s.myCall !== prev.myCall && s.myCall) score.tick('pick')
          if (s.myHide !== prev.myHide) score.tick('hover')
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
          if (s.round === ROUND_CAP) say('p3last', {}, { maxWait: 3 })
          if (playing && s.hider === ME) say('p3youHide', {}, { maxWait: 4 })
          else if (playing) say('p3youCall', {}, { maxWait: 4 })
          else say('p3hide', who(s.hider), { maxWait: 4 })
          if (s.round <= 2) say('p3hideCo', {}, { maxWait: 9 })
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
          say('p3sealed', {}, { maxWait: 2 })
          break
        case 'checking':
          later(0.3, () => chatter(s.phaseLength - 0.6))
          break
        case 'reveal': {
          const v = s.verdict!
          preloadVoice(s.finalists.flatMap((r) => ['p3.right.1', 'p3.right.2', 'p3.wrong.1', 'p3.wrong.2', 'p3.champ'].map((k) => `${k}.${CAST[r].id}`)))
          score.drumroll(VERDICT_AT - 0.1)
          later(VERDICT_AT, () => {
            const youGain = v.right ? v.guesser === ME : v.hider === ME
            if (playing) score[youGain ? 'survive' : 'fall'](true)
            else score.survive(false)
            if (playing && v.guesser === ME) say(v.right ? 'p3youRight' : 'p3youWrong', {}, { maxWait: 1.2 })
            else if (playing) say(v.right ? 'p3youCaught' : 'p3youFooled', {}, { maxWait: 1.2 })
            else say(v.right ? 'p3right' : 'p3wrong', who(v.guesser), { maxWait: 1.2 })
          })
          later(TRANSFER_AT, () => score.tick('seal'))
          break
        }
        case 'results':
          if (final) {
            later(0.6, () => {
              say(s.ending === 'empty' ? 'p3empty' : s.ending === 'coin' ? 'p3coin' : 'p3cap')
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
