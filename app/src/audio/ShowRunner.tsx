import { useEffect } from 'react'
import { CAST, ESCALATE_ROUND, ME, SPIN_LAND, SPIN_S, WALKOUT_S, WHEEL_LEAD, useRound } from '../stage/trapdoor/round'
import { flush, hush, preloadVoice, say } from './commentary'
import { score } from './score'

/**
 * Listens to the round and fires music cues + commentary. Keeps round.ts free of audio,
 * and works the same whether events come from the simulator or (later) the chain.
 *
 * The booth queues: every line is allowed to finish (see commentary.ts).
 */
export function ShowRunner() {
  useEffect(() => {
    const timers: number[] = []
    const later = (s: number, fn: () => void) => timers.push(window.setTimeout(fn, s * 1000))
    const clearAll = () => {
      while (timers.length) clearTimeout(timers.pop())
    }
    let countdown = 0
    const who = (seat: number) => ({ name: CAST[seat].name, id: CAST[seat].id })

    /** Analysis and hype, alternating, as long as each line can finish before `seconds`. */
    const chatter = (seconds: number) => {
      const end = performance.now() / 1000 + seconds
      let co = true
      let misses = 0
      const next = () => {
        const left = end - performance.now() / 1000
        const d = say(co ? 'blackoutCo' : 'blackoutLead', {}, { deadline: left - 0.5, maxWait: 8 })
        co = !co
        if (d === 0) {
          if (++misses < 2) next()
          return
        }
        misses = 0
        later(d + 0.5, next)
      }
      next()
    }

    const unsub = useRound.subscribe((s, prev) => {
      // The clock ran out on you: say so before anything else.
      // (A beat later: the round usually moves on in the same instant, and a phase change drops queued lines.)
      if (s.timedOut && !prev.timedOut) window.setTimeout(() => say(s.timedOut === 'kept' ? 'youTimeUpKept' : 'youTimeUpPicked', {}, { maxWait: 2 }), 60)
      // ---- phase changes ---------------------------------------------------------
      if (s.phase !== prev.phase) {
        clearAll()
        clearInterval(countdown)
        // Skipping the intro cuts the booth off; every other change lets the line finish.
        if (prev.phase === 'intro' && performance.now() / 1000 - prev.phaseAt < prev.phaseLength - 0.5) hush()
        else flush()
        score.setPhase(s.phase, s.phaseLength)
        switch (s.phase) {
          case 'intro':
            later(0.6, () => {
              say('intro')
              say('introCo', {}, { maxWait: 10 })
            })
            break
          case 'choosing': {
            if (!s.inRound[ME]) say('spectate', {}, { maxWait: 4 })
            else if (s.round === 1) say('choose', {}, { maxWait: 4 })
            else {
              say(s.round === ESCALATE_ROUND ? 'escalate' : 'chooseAgain', { n: s.round }, { maxWait: 4 })
              say('roundCo', {}, { maxWait: 9 })
            }
            let saidTen = false
            countdown = window.setInterval(() => {
              const st = useRound.getState()
              const left = st.phaseLength - (performance.now() / 1000 - st.phaseAt)
              if (left <= 10.5 && !saidTen && st.inRound[ME]) {
                saidTen = true
                say('tenSeconds', {}, { maxWait: 1.5 })
              }
              if (left <= 10 && left > 0) score.tick('count')
            }, 1000)
            break
          }
          case 'stepping':
            if (!s.timedOut) say('lock', {}, { maxWait: 2 })
            break
          case 'blackout':
            later(0.3, () => chatter(s.phaseLength - 0.3))
            break
          case 'reveal':
            say('walkout', {}, { deadline: WALKOUT_S + 0.4 })
            preloadVoice(
              CAST.flatMap((c) => ['safe.1', 'safe.2', 'safe.3', 'fall.1', 'fall.2', 'fall.3'].map((k) => `${k}.${c.id}`)),
            )
            break
          case 'rescue':
            say('wheel', {}, { deadline: WHEEL_LEAD + SPIN_LAND })
            // A drumroll under every spin; the result is called when it lands (see below).
            s.rescued.forEach((_, i) => later(WHEEL_LEAD + i * SPIN_S, () => score.drumroll(SPIN_LAND - 0.1)))
            break
          case 'results': {
            if (s.advancing) {
              later(0.6, () => {
                say('gameOver')
                say(s.advancing!.includes(ME) ? 'youThrough' : 'youOut', {}, { maxWait: 8 })
                say('gameOverCo', {}, { maxWait: 12 })
              })
              break
            }
            const n = s.alive.filter(Boolean).length
            const nobodyFell = n === s.inRound.filter(Boolean).length
            later(0.6, () => {
              if (nobodyFell) say('resultsAll')
              else say('results', { n })
              say('resultsCo', {}, { deadline: s.phaseLength - 1, maxWait: 8 })
            })
            break
          }
        }
      }

      // ---- choosing --------------------------------------------------------------
      if (s.phase === 'choosing') {
        if (s.hover !== prev.hover && s.hover !== null) score.tick('hover')
        if (s.myPick !== prev.myPick && s.myPick !== null) {
          score.tick('pick')
          later(0.25, () => say(prev.myPick === null ? 'firstPick' : 'changePick', {}, { filler: true }))
        }
        if (s.bumpedBy !== null && s.bumpedBy !== prev.bumpedBy) say('bumped', who(s.bumpedBy), { maxWait: 4 })
        s.committed.forEach((c, seat) => {
          if (c && !prev.committed[seat] && s.inRound[seat]) {
            score.tick('seal')
            say('seal', who(seat), { filler: true })
          }
        })
      }

      // ---- the wheel ---------------------------------------------------------------
      if (s.phase === 'rescue' && s.spun !== prev.spun && s.spun > 0) {
        const seat = s.rescued[s.spun - 1]
        score.survive(seat === ME)
        say(seat === ME ? 'youWheel' : 'wheelWin', who(seat), { maxWait: 1.2 })
      }
      if (s.phase === 'rescue' && s.dropped && !prev.dropped) {
        later(0.42, () => score.fall(false))
        say('wheelDrop', {}, { maxWait: 1.5 })
      }

      // ---- reveals ---------------------------------------------------------------
      if (s.phase === 'reveal' && s.revealed !== prev.revealed && s.revealed > 0) {
        const seat = s.revealOrder[s.revealed - 1]
        const you = seat === ME
        if (s.survived[seat]) {
          score.survive(you)
          say(you ? 'youSafe' : 'survive', who(seat), { maxWait: 1.2 })
        } else if (s.hold) {
          // Below 4: their trapdoor stays shut for the wheel.
          score.tick('seal')
          say(you ? 'youHeld' : 'held', who(seat), { maxWait: 1.2 })
        } else {
          // The trapdoor hangs for a beat before they drop: land the hit on the drop.
          later(0.42, () => score.fall(you))
          say(you ? 'youFall' : 'fall', who(seat), { maxWait: 1.2 })
        }
        // Your reveal comes last, after an extra beat: drumroll.
        const n = s.revealOrder.length
        if (s.revealOrder[n - 1] === ME && s.revealed === n - 1) {
          later(2.4, () => {
            say('youNext', {}, { maxWait: 1 })
            score.drumroll(1.9)
          })
        }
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
