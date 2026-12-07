import { useEffect } from 'react'
import { flush, hush, preloadVoice, say } from '../../audio/commentary'
import { score } from '../../audio/score'
import type { Phase } from '../trapdoor/round'
import { CAST, ME } from '../trapdoor/round'
import { MISS_HANG, PROWS, key, usePath, type PathPhase } from './path'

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

    const chatter = (seconds: number) => {
      const end = performance.now() / 1000 + seconds
      let co = true
      let misses = 0
      const next = () => {
        const left = end - performance.now() / 1000
        const d = say(co ? 'p2checkCo' : 'p2checkLead', {}, { deadline: left - 0.4, maxWait: 6 })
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
              if (left <= 10.5 && !saidTen && !st.locked[ME] && st.row[ME] >= 0 && st.row[ME] < PROWS) {
                saidTen = true
                say('tenSeconds', {}, { maxWait: 1.5 })
              }
              if (left <= 10 && left > 0 && !st.locked[ME]) score.tick('count')
            }, 1000)
            break
          }
          case 'stepping':
            say('p2lock', {}, { maxWait: 2 })
            break
          case 'checking':
            later(0.3, () => chatter(s.phaseLength - 0.3))
            break
          case 'reveal':
            preloadVoice(s.runners.flatMap((r) => ['p2.adv.1', 'p2.adv.2', 'p2.adv.3', 'p2.miss.1', 'p2.miss.2', 'p2.across.1'].map((k) => `${k}.${CAST[r].id}`)))
            break
          case 'results':
            if (s.advancing) {
              later(0.6, () => {
                say('p2over')
                if (s.runners.includes(ME)) say(s.advancing!.includes(ME) ? 'p2youThrough' : 'p2youOut', {}, { maxWait: 8 })
                say('p2overCo', {}, { maxWait: 12 })
              })
            } else {
              later(0.5, () => say('p2results', {}, { deadline: s.phaseLength - 0.5, maxWait: 3 }))
            }
            break
        }
      }

      if (s.phase === 'choosing') {
        if (s.hover !== prev.hover && s.hover !== null) score.tick('hover')
        if (s.myPick !== prev.myPick && s.myPick !== null) score.tick('pick')
        s.locked.forEach((l, seat) => {
          if (l && !prev.locked[seat] && seat === ME) score.tick('seal')
          if (l && !prev.locked[seat] && seat !== ME) {
            score.tick('seal')
            const scannedNow = s.scanFlash !== prev.scanFlash && s.scanFlash?.seat === seat
            if (!scannedNow) say('p2sent', who(seat), { filler: true })
          }
        })
        if (s.scanFlash && s.scanFlash !== prev.scanFlash) {
          if (s.scanFlash.seat === ME) say('p2youScan', {}, { maxWait: 2 })
          else say('p2scan', who(s.scanFlash.seat), { maxWait: 2 })
        }
        if (s.lastScan && s.lastScan !== prev.lastScan) {
          score.tick('seal')
          say(s.lastScan.safe ? 'p2scanSafe' : 'p2scanBad', {}, { maxWait: 2 })
        }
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
    }
  }, [])
  return null
}
