import { useEffect } from 'react'
import { flush, hush, preloadVoice, say } from '../../audio/commentary'
import { score } from '../../audio/score'
import { onAir } from '../broadcast'
import type { Phase } from '../trapdoor/round'
import { CAST, ME, SPIN_LAND, SPIN_S, WHEEL_LEAD } from '../trapdoor/round'
import { MISS_HANG, PROWS, howDecided, jumped, key, usePath, type PathPhase } from './path'

/** Game 2's phases on the score's Game 1 cues. */
const MUSIC: Record<PathPhase, Phase> = {
  loading: 'loading',
  intro: 'intro',
  choosing: 'choosing',
  stepping: 'stepping',
  checking: 'blackout',
  reveal: 'reveal',
  results: 'results',
}

/** Music cues and commentary for Game 2, driven by the director's state (same shape as ShowRunner). */
export function PathShow() {
  useEffect(() => {
    const timers: number[] = []
    const later = (s: number, fn: () => void) => timers.push(window.setTimeout(fn, s * 1000))
    const clearAll = () => {
      while (timers.length) clearTimeout(timers.pop())
    }
    let countdown = 0
    const who = (seat: number) => ({ name: CAST[seat].name, id: CAST[seat].id })

    /** The two finalists are known: say so, and say how they were chosen if it wasn't simply "first two across". */
    const announce = () =>
      later(0.6, () => {
        const s = usePath.getState()
        if (!s.advancing) return
        say('p2over')
        const how = howDecided(s, s.advancing).kind
        if (how === 'draw') say('p2tieCo', {}, { maxWait: 14 })
        else if (how === 'capDraw') say('p2capTieCo', {}, { maxWait: 14 })
        else if (how === 'cap') say('p2capCo', {}, { maxWait: 14 })
        if (s.runners.includes(ME)) say(s.advancing.includes(ME) ? 'p2youThrough' : 'p2youOut', {}, { maxWait: 8 })
        say('p2overCo', {}, { maxWait: 12 })
      })

    /** The rival the wait sequence has just cut to (once per shot), or null. */
    let rivalKey = ''
    const rivalOnAir = () => {
      const m = /^wait-rival-(\d)-/.exec(onAir.key)
      if (!m || onAir.key === rivalKey) return null
      rivalKey = onAir.key
      return Number(m[1])
    }
    // Before every step is in (you've jumped, others are still choosing or sending) the booth
    // only fills silences: a word on whoever the camera is on.
    const watchRivals = window.setInterval(() => {
      const st = usePath.getState()
      if ((st.phase !== 'choosing' && st.phase !== 'stepping') || !/^wait-rival-/.test(onAir.key) || onAir.key === rivalKey) return
      const m = /^wait-rival-(\d)-/.exec(onAir.key)!
      if (say('p2waitRival', who(Number(m[1])), { filler: true }) > 0) rivalKey = onAir.key
    }, 500)

    const chatter = (seconds: number) => {
      const end = performance.now() / 1000 + seconds
      let co = true
      let misses = 0
      const next = () => {
        const left = end - performance.now() / 1000
        // The picture is on a rival: talk about them. Otherwise Nia explains and Max winds it up, in turn.
        const rival = rivalOnAir()
        const d = rival !== null ? say('p2waitRival', who(rival), { deadline: left - 0.4, maxWait: 6 }) : say(co ? 'p2checkCo' : 'p2checkLead', {}, { deadline: left - 0.4, maxWait: 6 })
        if (rival === null) co = !co
        if (d === 0) {
          if (++misses < 2) next()
          return
        }
        misses = 0
        later(d + 0.4, next)
      }
      next()
    }

    // Started mid-phase (carried over from Game 1): play the current phase's music.
    const s0 = usePath.getState()
    score.setPhase(MUSIC[s0.phase], s0.phaseLength)

    const unsub = usePath.subscribe((s, prev) => {
      if (s.phase !== prev.phase) {
        clearAll()
        clearInterval(countdown)
        if (prev.phase === 'intro' && performance.now() / 1000 - prev.phaseAt < prev.phaseLength - 0.5) hush()
        else flush()
        score.setPhase(MUSIC[s.phase], s.phaseLength)
        const playing = s.row[ME] >= 0 && s.row[ME] < PROWS
        switch (s.phase) {
          case 'intro':
            if (s.phaseLength > 6)
              later(0.8, () => {
                say('p2intro')
                say('p2introCo', {}, { maxWait: 10 })
              })
            break
          case 'choosing': {
            if (!playing && !s.runners.includes(ME)) say('p2spectate', {}, { maxWait: 4 })
            else if (playing) {
              say(s.round === 1 ? 'p2choose' : 'p2chooseAgain', {}, { maxWait: 4 })
              if (s.round > 1) say('p2roundCo', {}, { maxWait: 8 })
            }
            let saidTen = false
            countdown = window.setInterval(() => {
              const st = usePath.getState()
              const left = st.phaseLength - (performance.now() / 1000 - st.phaseAt)
              if (left <= 10.5 && !saidTen && !jumped(st) && st.row[ME] >= 0 && st.row[ME] < PROWS) {
                saidTen = true
                say('tenSeconds', {}, { maxWait: 1.5 })
              }
              if (left <= 10 && left > 0 && !jumped(st)) score.tick('count')
            }, 1000)
            break
          }
          case 'stepping':
            if (!s.timedOut) say('p2lock', {}, { maxWait: 2 })
            break
          case 'checking':
            later(0.3, () => chatter(s.phaseLength - 0.3))
            break
          case 'reveal':
            preloadVoice(s.runners.flatMap((r) => ['p2.adv.1', 'p2.adv.2', 'p2.adv.3', 'p2.miss.1', 'p2.miss.2', 'p2.across.1'].map((k) => `${k}.${CAST[r].id}`)))
            break
          case 'results':
            if (s.advancing) announce()
            else if (s.draw) {
              // A tie goes to the wheel: a drumroll under every spin, the pick called as it lands.
              later(0.5, () => say('p2wheel', {}, { deadline: WHEEL_LEAD + SPIN_LAND - 0.5 }))
              s.draw.won.forEach((seat, i) => {
                later(WHEEL_LEAD + i * SPIN_S, () => score.drumroll(SPIN_LAND - 0.1))
                later(WHEEL_LEAD + i * SPIN_S + SPIN_LAND, () => {
                  score.survive(seat === ME)
                  say(seat === ME ? 'p2youWheel' : 'p2wheelWin', who(seat), { maxWait: 1.2 })
                })
              })
            } else {
              later(0.5, () => say('p2results', {}, { deadline: s.phaseLength - 0.5, maxWait: 3 }))
            }
            break
        }
      }

      // The wheel has finished: the finalists are announced (same phase, so not caught above).
      if (s.phase === 'results' && prev.phase === 'results' && s.advancing && !prev.advancing) announce()

      // You've just jumped: Nia on what happened to your column.
      // The clock ran out on you. (A beat later: the round often moves on in the same instant, and a phase change drops queued lines.)
      if (s.timedOut && !prev.timedOut) window.setTimeout(() => say(s.timedOut === 'kept' ? 'youTimeUpKept' : 'youTimeUpPicked', {}, { maxWait: 2 }), 60)
      else if (s.phase === 'choosing' && jumped(s) && !jumped(prev) && prev.phase === 'choosing' && !s.timedOut) later(1.1, () => say('p2youJumped', {}, { maxWait: 3 }))

      if (s.phase === 'choosing') {
        if (s.hover !== prev.hover && s.hover !== null) score.tick('hover')
        if (s.myPick !== prev.myPick && s.myPick !== null) score.tick('pick')
        s.locked.forEach((l, seat) => {
          if (l && !prev.locked[seat] && seat === ME) score.tick('seal')
          if (l && !prev.locked[seat] && seat !== ME) {
            score.tick('seal')
            say('p2sent', who(seat), { filler: true })
          }
        })
      }

      // Your hint has landed on the pillar that crumbled under you: Nia reads it out (for you alone).
      if (s.known !== prev.known && s.lastMiss) {
        const k = key(s.lastMiss.row, s.lastMiss.col)
        const side = s.known.get(k)
        if ((side === 'left' || side === 'right') && prev.known.get(k) !== side)
          later(prev.known.get(k) === 'crumbled' ? 0.2 : 2.4, () => say(side === 'left' ? 'p2hintLeft' : 'p2hintRight', {}, { maxWait: 5 }))
      }

      if (s.phase === 'reveal' && s.revealed !== prev.revealed && s.revealed > 0) {
        const seat = s.revealOrder[s.revealed - 1]
        const you = seat === ME
        if (s.advanced[seat]) {
          score.survive(you)
          if (s.row[seat] >= PROWS) say(you ? 'p2youAcross' : 'p2across', who(seat), { maxWait: 1.2 })
          else say(you ? 'p2youAdv' : 'p2adv', who(seat), { maxWait: 1.2 })
        } else {
          later(MISS_HANG, () => score.fall(you))
          say(you ? 'p2youMiss' : 'p2miss', who(seat), { maxWait: 1.2 })
        }
        const n = s.revealOrder.length
        if (s.revealOrder[n - 1] === ME && s.revealed === n - 1) {
          later(2.2, () => {
            say('p2youNext', {}, { maxWait: 1 })
            score.drumroll(1.9)
          })
        }
      }
    })
    return () => {
      unsub()
      clearAll()
      clearInterval(countdown)
      clearInterval(watchRivals)
    }
  }, [])
  return null
}
