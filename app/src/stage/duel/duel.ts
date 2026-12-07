import { create } from 'zustand'
import { ME } from '../trapdoor/round'
import type { ChainStep } from '../trapdoor/round'
import { useShow } from '../show'
import { CHOOSE_S as CHOOSE_DEFAULT, canStillSend, isLate, onlineClock, type TimedOut } from '../clock'

/**
 * Game 3 director: Cover Duel (D41). Each round both finalists seal two choices at the same
 * time (encrypted inputs): the cover they hide behind and the opponent's cover they shoot at.
 * When both are sealed the contract reveals all four together: both stand up and fire at once.
 * A shot at the cover the opponent hid behind costs them a life.
 *
 * Covers are addressed here by SLOT: 0, 1, 2 along world +X, the same for both rows, so slot 0
 * is on the left of the screen for both rows in the player's view. The contract numbers each
 * row's standing covers left to right from that finalist's own view; `toLogical` /
 * `fromLogical` convert.
 */

export const START_LIVES = 3
export const SLOTS = 3
/** From this round on, one cover a side is destroyed. */
export const BREAK_ROUND = 5
/** After this round the finalist with more lives wins (level: sudden death). */
export const ROUND_CAP = 8
/** Last possible round: still undecided, the encrypted coin decides. */
export const HARD_CAP = 12
export type Ending = 'knockout' | 'lives' | 'sudden' | 'coin'

const params = new URLSearchParams(window.location.search)
const CHOOSE_S = Number(params.get('choose') ?? CHOOSE_DEFAULT)
const INTRO_S = 14
export const STEP_S = 2.6
export const CHECK_S = 5
/** Reveal timeline (seconds after the moves come back): both rise, both fire, the paint lands. */
export const RISE_AT = 0.7
export const FIRE_AT = 1.9
export const IMPACT_AT = 2.15
const REVEAL_S = 6.6
/** Bots seal this long into a round (seconds), or sooner once you have sealed. */
const BOT_SEAL_MIN = 4
const BOT_SEAL_SPREAD = 5
const AFTER_YOU_MIN = 1.2
const AFTER_YOU_SPREAD = 1.3
const RESULTS_S = 5

export type DuelPhase = 'loading' | 'intro' | 'choosing' | 'stepping' | 'checking' | 'reveal' | 'results'

export interface Verdict {
  round: number
  /** Slot each finalist hid behind (their own row). */
  hide: Record<number, number>
  /** Slot of the opponent's row each finalist fired at. */
  shot: Record<number, number>
  /** Was this finalist hit? */
  hit: Record<number, boolean>
  /** Sudden death: lives don't change. */
  sudden: boolean
}

interface DuelState {
  phase: DuelPhase
  phaseAt: number
  phaseLength: number
  round: number
  game: number
  loaded: boolean

  /** finalists[0] takes the +Z row (nearest the player's camera): you, when you're in the final. */
  finalists: [number, number]
  /** Lives as of the start of this round, by seat. */
  lives: number[]
  /** Destroyed cover slot by seat (−1 while all three stand). */
  broken: number[]
  sudden: boolean
  locked: boolean[]

  myHide: number | null
  myShot: number | null
  /** The clock ran out this round: your move was chosen for you. */
  timedOut: TimedOut

  verdict: Verdict | null
  revealAt: number
  history: Verdict[]
  /** Game over: the champion. */
  champion: number | null
  ending: Ending | null
  chain: ChainStep[]

  // ---- online (Sepolia) ----
  online: boolean
  isBot: boolean[]
  sending: boolean
  netError: string | null
  settled: boolean

  goOnline: (isBot: boolean[], finalists: [number, number]) => void
  /** `broken`: destroyed cover per seat in the contract's numbering (own view; ≥ 3 = none). */
  netOpen: (o: { round: number; deadline: number; broken: Record<number, number>; sudden: boolean; lives?: Record<number, number>; instant?: boolean }) => void
  netLocked: (seat: number) => void
  netResolved: () => void
  /** `hide` / `shot` per seat, in the contract's numbering (indices into standing covers). */
  netRevealed: (r: { hide: Record<number, number>; shot: Record<number, number>; lives: Record<number, number>; champion: number | null; ending: Ending | null }) => void

  setLoaded: () => void
  ready: () => void
  skipIntro: () => void
  setHide: (slot: number) => void
  setShot: (slot: number) => void
  lockIn: () => void
  replay: () => void
}

/** Online: the move transaction (set by the chain driver). Arguments are in the contract's numbering. */
export const duelHooks: { move: ((hide: number, shot: number) => Promise<void>) | null } = { move: null }

const timers: number[] = []
const now = () => performance.now() / 1000
const later = (s: number, fn: () => void) => timers.push(window.setTimeout(fn, s * 1000))
const clearTimers = () => {
  while (timers.length) clearTimeout(timers.pop())
}
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]
/** Bots' sealed moves this round (simulated). */
const botMoves = new Map<number, { hide: number; shot: number }>()

type Rows = Pick<DuelState, 'finalists' | 'broken'>
export const opponentOf = (st: Pick<DuelState, 'finalists'>, seat: number) => (st.finalists[0] === seat ? st.finalists[1] : st.finalists[0])
/** Slots still standing on a finalist's row. */
export const standing = (st: Rows, seat: number) => [0, 1, 2].filter((s) => s !== st.broken[seat])
/** A row's own left-to-right numbering runs against world X for the −Z row. */
const own = (st: Rows, seat: number, slot: number) => (st.finalists[0] === seat ? slot : SLOTS - 1 - slot)
const ownStanding = (st: Rows, seat: number) =>
  standing(st, seat)
    .map((s) => own(st, seat, s))
    .sort((a, b) => a - b)
/** Slot on `seat`'s row → the contract's index into that row's standing covers. */
export const toLogical = (st: Rows, seat: number, slot: number) => Math.max(0, ownStanding(st, seat).indexOf(own(st, seat, slot)))
/** The contract's index into `seat`'s standing covers → slot. */
export function fromLogical(st: Rows, seat: number, k: number) {
  const ids = ownStanding(st, seat)
  return own(st, seat, ids[Math.min(k, ids.length - 1)])
}

const CHAIN = (): ChainStep[] => [
  { label: 'Moves sealed', detail: 'two encrypted moves', state: 'pending' },
  { label: 'Mined', detail: '~10 s on Sepolia', state: 'pending' },
  { label: 'Covers checked', detail: 'on encrypted values', state: 'pending' },
  { label: 'Decrypt', detail: 'both moves, together', state: 'pending' },
]

function practiceFinalists(): [number, number] {
  const others = [0, 1, 2, 3, 4, 5, 6, 7].filter((s) => s !== ME)
  return [ME, others[Math.floor(Math.random() * others.length)]]
}

const fresh = (finalists: [number, number]) => {
  const lives = Array(8).fill(0)
  for (const s of finalists) lives[s] = START_LIVES
  return {
    phase: 'loading' as DuelPhase,
    phaseAt: now(),
    phaseLength: 0,
    round: 0,
    finalists,
    lives,
    broken: Array(8).fill(-1),
    sudden: false,
    locked: Array(8).fill(false),
    myHide: null as number | null,
    myShot: null as number | null,
    timedOut: false as TimedOut,
    verdict: null as Verdict | null,
    revealAt: 0,
    history: [] as Verdict[],
    champion: null as number | null,
    ending: null as Ending | null,
    chain: [] as ChainStep[],
  }
}

/** Lives to show right now: the hits land on screen at IMPACT_AT, before the round is settled. */
export function livesShown(st: Pick<DuelState, 'phase' | 'verdict' | 'revealAt' | 'lives'>, seat: number, t = now()) {
  const v = st.verdict
  if (st.phase === 'reveal' && v && !v.sudden && v.hit[seat] && t - st.revealAt >= IMPACT_AT) return Math.max(0, st.lives[seat] - 1)
  return st.lives[seat]
}

export const useDuel = create<DuelState>((set, get) => {
  const go = (phase: DuelPhase, length: number, extra: Partial<DuelState> = {}) =>
    set({ phase, phaseAt: now(), phaseLength: length, ...extra })
  const step = (i: number, state: ChainStep['state']) =>
    set({ chain: get().chain.map((s, k) => (k === i ? { ...s, state } : k < i && state === 'active' ? { ...s, state: 'done' } : s)) })
  const playing = () => get().finalists.includes(ME)

  /** Fill in whatever you haven't chosen (out of time). */
  function fillMine() {
    const st = get()
    const patch: Partial<DuelState> = {}
    if (st.myHide === null) patch.myHide = pick(standing(st, ME))
    if (st.myShot === null) patch.myShot = pick(standing(st, opponentOf(st, ME)))
    set(patch)
  }

  function startGame() {
    clearTimers()
    const fin = useShow.getState().finalists
    const finalists: [number, number] = fin.length === 2 ? [fin[0], fin[1]] : practiceFinalists()
    // Your row is the one nearest the camera.
    if (finalists[1] === ME) finalists.reverse()
    set({ ...fresh(finalists) })
  }

  /** A bot seals its (simulated) move. */
  function sealBot(seat: number, round: number) {
    const s2 = get()
    if (s2.phase !== 'choosing' || s2.round !== round || s2.locked[seat]) return
    botMoves.set(seat, { hide: pick(standing(s2, seat)), shot: pick(standing(s2, opponentOf(s2, seat))) })
    const locked = [...s2.locked]
    locked[seat] = true
    set({ locked })
    maybeResolve()
  }

  function startRound() {
    clearTimers()
    const st = get()
    const round = st.round + 1
    const broken = [...st.broken]
    if (round === BREAK_ROUND) for (const s of st.finalists) broken[s] = Math.floor(Math.random() * SLOTS)
    botMoves.clear()
    go('choosing', CHOOSE_S, {
      round,
      broken,
      locked: Array(8).fill(false),
      myHide: null,
      myShot: null,
      timedOut: false,
      verdict: null,
      revealAt: 0,
      chain: [],
    })
    // Bots take a moment: they're seen moving between their covers until they seal.
    for (const seat of st.finalists) {
      if (seat === ME) continue
      later(BOT_SEAL_MIN + Math.random() * BOT_SEAL_SPREAD, () => sealBot(seat, round))
    }
    later(CHOOSE_S, () => {
      const s2 = get()
      if (s2.phase !== 'choosing' || !playing() || s2.locked[ME]) return
      // Out of time: the missing choices are made for you.
      const had = s2.myHide !== null && s2.myShot !== null
      fillMine()
      set({ timedOut: had ? 'kept' : 'picked' })
      get().lockIn()
    })
  }

  function maybeResolve() {
    const st = get()
    if (st.phase !== 'choosing' || !st.finalists.every((s) => st.locked[s])) return
    go('stepping', STEP_S, { chain: CHAIN() })
    step(0, 'done')
    step(1, 'active')
    later(STEP_S, () => {
      step(2, 'active')
      go('checking', CHECK_S)
      later(CHECK_S * 0.45, () => step(3, 'active'))
      later(CHECK_S, resolve)
    })
  }

  function resolve() {
    const st = get()
    const [a, b] = st.finalists
    const move = (seat: number) => (seat === ME ? { hide: st.myHide!, shot: st.myShot! } : botMoves.get(seat)!)
    const hide = { [a]: move(a).hide, [b]: move(b).hide }
    const shot = { [a]: move(a).shot, [b]: move(b).shot }
    const hit = { [a]: shot[b] === hide[a], [b]: shot[a] === hide[b] }
    const verdict: Verdict = { round: st.round, hide, shot, hit, sudden: st.sudden }
    go('reveal', REVEAL_S, { verdict, revealAt: now() })
    later(REVEAL_S, settle)
  }

  function settle() {
    step(3, 'done')
    const st = get()
    const v = st.verdict!
    const [a, b] = st.finalists
    const lives = [...st.lives]
    let sudden = st.sudden
    let champion: number | null = null
    let ending: Ending | null = null
    if (st.sudden) {
      if (v.hit[a] !== v.hit[b]) {
        champion = v.hit[a] ? b : a
        ending = 'sudden'
      }
    } else {
      if (v.hit[a]) lives[a]--
      if (v.hit[b]) lives[b]--
      if ((lives[a] === 0) !== (lives[b] === 0)) {
        champion = lives[a] === 0 ? b : a
        ending = 'knockout'
      } else if (lives[a] === 0 || st.round >= ROUND_CAP) {
        if (lives[a] !== lives[b]) {
          champion = lives[a] > lives[b] ? a : b
          ending = 'lives'
        } else sudden = true
      }
    }
    if (champion === null && st.round >= HARD_CAP) {
      champion = Math.random() < 0.5 ? a : b
      ending = 'coin'
    }
    const history = [...st.history, v]
    if (champion !== null) {
      go('results', 0, { lives, sudden, history, champion, ending, chain: [] })
      return
    }
    go('results', RESULTS_S, { lives, sudden, history, chain: [] })
    later(RESULTS_S, startRound)
  }

  return {
    ...fresh(practiceFinalists()),
    game: 1,
    loaded: false,
    online: false,
    isBot: Array.from({ length: 8 }, (_, s) => s !== ME),
    sending: false,
    netError: null,
    settled: false,
    setLoaded: () => {
      if (get().loaded) return
      if (!get().online) startGame()
      set({ loaded: true })
    },
    ready: () => {
      if (get().phase !== 'loading') return
      go('intro', INTRO_S)
      if (!get().online) later(INTRO_S, () => get().phase === 'intro' && startRound())
    },
    skipIntro: () => {
      if (get().phase !== 'intro') return
      if (get().online) set({ phaseLength: 0.01, phaseAt: now() - 1 })
      else startRound()
    },
    setHide: (slot) => {
      const st = get()
      if (st.phase !== 'choosing' || !playing() || st.locked[ME] || st.sending || !standing(st, ME).includes(slot)) return
      set({ myHide: slot })
    },
    setShot: (slot) => {
      const st = get()
      if (st.phase !== 'choosing' || !playing() || st.locked[ME] || st.sending || !standing(st, opponentOf(st, ME)).includes(slot)) return
      set({ myShot: slot })
    },
    lockIn: () => {
      const st = get()
      if (st.phase !== 'choosing' || !playing() || st.locked[ME]) return
      if (st.myHide === null || st.myShot === null) return
      if (st.online) {
        if (st.sending) return
        set({ sending: true, netError: null })
        // A failure after the round moved on (deadline auto-move) isn't worth showing.
        duelHooks.move!(toLogical(st, ME, st.myHide), toLogical(st, opponentOf(st, ME), st.myShot))
          .then(() => get().netLocked(ME))
          .catch((e: Error) => {
            const live = get().phase === 'choosing' && get().round === st.round
            // It arrived after the round closed: the contract makes the move, and that's all the player needs to know.
            if (live && isLate(e)) set({ sending: false, netError: null, timedOut: 'picked', locked: get().locked.map((l, k) => l || k === ME) })
            else set({ sending: false, netError: live ? e.message : null })
          })
        return
      }
      const locked = [...st.locked]
      locked[ME] = true
      set({ locked })
      // Once you've sealed, a bot doesn't keep you waiting.
      for (const seat of st.finalists) if (seat !== ME) later(AFTER_YOU_MIN + Math.random() * AFTER_YOU_SPREAD, () => sealBot(seat, st.round))
      maybeResolve()
    },
    // ---- online: the chain driver feeds these ------------------------------------------------
    goOnline: (isBot, finalists) => {
      clearTimers()
      const { phase, phaseAt, phaseLength, loaded } = get()
      // Keep the screen where it is (the stage may already be in its intro).
      set({ online: true, isBot, ...fresh(finalists), phase, phaseAt, phaseLength, loaded })
    },
    netOpen: (o) => {
      clearTimers()
      const st = get()
      const broken = [...st.broken]
      const lives = [...st.lives]
      for (const seat of st.finalists) {
        const b = o.broken[seat]
        broken[seat] = b === undefined || b >= SLOTS ? -1 : st.finalists[0] === seat ? b : SLOTS - 1 - b
        if (o.lives) lives[seat] = o.lives[seat]
      }
      go('choosing', onlineClock(o.deadline), {
        round: o.round,
        broken,
        lives,
        sudden: o.sudden,
        locked: Array(8).fill(false),
        myHide: null,
        myShot: null,
        timedOut: false,
        verdict: null,
        revealAt: 0,
        chain: [],
        sending: false,
        netError: null,
        settled: false,
      })
      // A bot's move is drawn on-chain when the round resolves; show it "sealing" after a while.
      for (const seat of st.finalists) {
        if (!st.isBot[seat]) continue
        if (o.instant) get().netLocked(seat)
        else later(BOT_SEAL_MIN + Math.random() * BOT_SEAL_SPREAD, () => get().netLocked(seat))
      }
      // Out of time: this browser sends your move (your choices so far, the rest at random).
      if (o.deadline > 0)
        later(get().phaseLength, () => {
          const s2 = get()
          if (s2.phase !== 'choosing' || s2.round !== o.round || !playing() || s2.locked[ME] || s2.sending) return
          // Too late even to send: the contract draws your move when the round is advanced.
          if (!canStillSend(o.deadline)) return void set({ timedOut: 'picked', locked: s2.locked.map((l, k) => l || k === ME) })
          const had = s2.myHide !== null && s2.myShot !== null
          fillMine()
          set({ timedOut: had ? 'kept' : 'picked' })
          get().lockIn()
        })
    },
    netLocked: (seat) => {
      const st = get()
      if (st.phase !== 'choosing' || st.locked[seat]) return
      const locked = [...st.locked]
      locked[seat] = true
      set({ locked, ...(seat === ME ? { sending: false } : {}) })
      // Your move is in: a bot opponent is shown sealing straight after (its move is drawn on-chain at the resolve).
      if (seat === ME) for (const s of st.finalists) if (st.isBot[s]) later(AFTER_YOU_MIN + Math.random() * AFTER_YOU_SPREAD, () => get().netLocked(s))
    },
    netResolved: () => {
      if (get().phase !== 'choosing') return
      clearTimers()
      const locked = [...get().locked]
      for (const s of get().finalists) locked[s] = true
      go('stepping', STEP_S, { chain: CHAIN(), locked })
      step(0, 'done')
      step(1, 'done')
      step(2, 'done')
      step(3, 'active')
      later(STEP_S, () => go('checking', 40))
    },
    netRevealed: (r) => {
      const st = get()
      if (st.phase !== 'stepping' && st.phase !== 'checking') return
      clearTimers()
      const [a, b] = st.finalists
      const hide = { [a]: fromLogical(st, a, r.hide[a]), [b]: fromLogical(st, b, r.hide[b]) }
      // A finalist's shot is an index into the opponent's standing covers.
      const shot = { [a]: fromLogical(st, b, r.shot[a]), [b]: fromLogical(st, a, r.shot[b]) }
      const hit = { [a]: shot[b] === hide[a], [b]: shot[a] === hide[b] }
      const verdict: Verdict = { round: st.round, hide, shot, hit, sudden: st.sudden }
      step(3, 'done')
      // If your move was made for you (deadline), show what the contract chose.
      go('reveal', REVEAL_S, { verdict, revealAt: now(), ...(playing() ? { myHide: hide[ME], myShot: shot[ME] } : {}) })
      later(REVEAL_S, () => {
        const s2 = get()
        const lives = [...s2.lives]
        lives[a] = r.lives[a]
        lives[b] = r.lives[b]
        const history = [...s2.history, verdict]
        if (r.champion !== null) {
          go('results', 0, { lives, history, champion: r.champion, ending: r.ending, chain: [] })
          return
        }
        go('results', RESULTS_S, { lives, history, chain: [] })
        later(3.5, () => set({ settled: true }))
      })
    },
    replay: () => {
      startGame()
      set({ game: get().game + 1, loaded: true })
      go('intro', 4)
      later(4, startRound)
    },
  }
})

if (import.meta.env.DEV) (window as unknown as { __duel: typeof useDuel }).__duel = useDuel
