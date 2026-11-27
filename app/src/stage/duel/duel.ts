import { create } from 'zustand'
import { ME } from '../trapdoor/round'
import type { ChainStep } from '../trapdoor/round'
import { useShow } from '../show'

/**
 * Game 3 director, simulated (D37). Phases mirror the planned chain flow: both players send
 * a sealed move (encrypted input) → the contract compares the hidden count's parity with the
 * call without seeing either → the KMS decrypts one public bit (right or wrong) → each
 * finalist privately decrypts their own pouch.
 */

export const START_MARBLES = 10
export const ROUND_CAP = 6
export const MAX_HIDE = 10
export type Call = 'odd' | 'even'

const params = new URLSearchParams(window.location.search)
const CHOOSE_S = Number(params.get('choose') ?? 20)
const INTRO_S = 14
export const STEP_S = 3.2
export const CHECK_S = 7
/** Reveal timeline (seconds after the verdict comes back). */
export const OPEN_AT = 0.4
export const VERDICT_AT = 1.5
export const TRANSFER_AT = 2.7
const REVEAL_S = 6.2
const RESULTS_S = 5

export type DuelPhase = 'loading' | 'intro' | 'choosing' | 'stepping' | 'checking' | 'reveal' | 'results'

export interface Verdict {
  hider: number
  guesser: number
  /** Marbles actually hidden (clamped to the hider's pouch). */
  hidden: number
  call: Call
  right: boolean
  /** Marbles that changed hands. */
  paid: number
}

interface DuelState {
  phase: DuelPhase
  phaseAt: number
  phaseLength: number
  round: number
  game: number
  loaded: boolean

  finalists: [number, number]
  /** Pouches as of the start of this round (the true, encrypted values). */
  pouch: number[]
  hider: number
  guesser: number
  locked: boolean[]

  myHide: number
  myCall: Call | null

  verdict: Verdict | null
  revealAt: number
  history: Verdict[]
  /** Game over: the champion. */
  champion: number | null
  /** How it ended. */
  ending: 'empty' | 'cap' | 'coin' | null
  chain: ChainStep[]

  // ---- online (Sepolia) ----
  online: boolean
  isBot: boolean[]
  sending: boolean
  netError: string | null
  settled: boolean
  /** Waiting for your pouch to decrypt after the verdict. */
  decrypting: boolean

  goOnline: (isBot: boolean[], finalists: [number, number]) => void
  netOpen: (o: { round: number; hider: number; guesser: number; deadline: number; pouch?: number[]; instant?: boolean }) => void
  netLocked: (seat: number) => void
  netResolved: () => void
  netDecrypting: () => void
  netRevealed: (r: { right: boolean; myPouch: number | null; champion: number | null; emptied: boolean }) => void

  setLoaded: () => void
  ready: () => void
  skipIntro: () => void
  setHide: (n: number) => void
  setCall: (c: Call) => void
  lockIn: () => void
  replay: () => void
}

/** Online: the move transactions (set by the chain driver). */
export const duelHooks: {
  hide: ((n: number) => Promise<void>) | null
  guess: ((odd: boolean) => Promise<void>) | null
} = { hide: null, guess: null }

const timers: number[] = []
const now = () => performance.now() / 1000
const later = (s: number, fn: () => void) => timers.push(window.setTimeout(fn, s * 1000))
const clearTimers = () => {
  while (timers.length) clearTimeout(timers.pop())
}
/** Encrypted coin (simulated): who hides first, and tie-breaks. */
let coin = Math.random() < 0.5
/** Bots' sealed moves this round. */
const botMoves = new Map<number, { hide: number; call: Call }>()

const CHAIN = (): ChainStep[] => [
  { label: 'Moves sealed', detail: 'two encrypted inputs', state: 'pending' },
  { label: 'Mined', detail: '~10 s on Sepolia', state: 'pending' },
  { label: 'Parity check', detail: 'on encrypted values', state: 'pending' },
  { label: 'Decrypt', detail: 'right or wrong (public)', state: 'pending' },
  { label: 'Your pouch', detail: 'decrypted for you only', state: 'pending' },
]

function botHide(own: number, other: number) {
  // Ahead: play small. Behind: swing big. Always a little unpredictable.
  const cap = Math.min(MAX_HIDE, own)
  const base = own > other ? 1 + Math.random() * 3 : own < other ? 2 + Math.random() * 6 : 1 + Math.random() * 5
  return Math.max(1, Math.min(cap, Math.round(base)))
}

function practiceFinalists(): [number, number] {
  const others = [0, 1, 2, 3, 4, 5, 6, 7].filter((s) => s !== ME)
  return [ME, others[Math.floor(Math.random() * others.length)]]
}

const fresh = (finalists: [number, number]) => {
  const pouch = Array(8).fill(0)
  for (const s of finalists) pouch[s] = START_MARBLES
  return {
    phase: 'loading' as DuelPhase,
    phaseAt: now(),
    phaseLength: 0,
    round: 0,
    finalists,
    pouch,
    hider: finalists[0],
    guesser: finalists[1],
    locked: Array(8).fill(false),
    myHide: 3,
    myCall: null as Call | null,
    verdict: null,
    revealAt: 0,
    history: [] as Verdict[],
    champion: null,
    ending: null,
    chain: [] as ChainStep[],
  }
}

export const useDuel = create<DuelState>((set, get) => {
  const go = (phase: DuelPhase, length: number, extra: Partial<DuelState> = {}) =>
    set({ phase, phaseAt: now(), phaseLength: length, ...extra })
  const step = (i: number, state: ChainStep['state']) =>
    set({ chain: get().chain.map((s, k) => (k === i ? { ...s, state } : k < i && state === 'active' ? { ...s, state: 'done' } : s)) })
  const playing = () => get().finalists.includes(ME)

  function startGame() {
    clearTimers()
    coin = Math.random() < 0.5
    const fin = useShow.getState().finalists
    const finalists: [number, number] = fin.length === 2 ? [fin[0], fin[1]] : practiceFinalists()
    set({ ...fresh(finalists) })
  }

  function startRound() {
    clearTimers()
    const st = get()
    const round = st.round + 1
    const [a, b] = st.finalists
    const firstHider = coin ? a : b
    const hider = round % 2 === 1 ? firstHider : firstHider === a ? b : a
    const guesser = hider === a ? b : a
    botMoves.clear()
    go('choosing', CHOOSE_S, {
      round,
      hider,
      guesser,
      locked: Array(8).fill(false),
      myHide: Math.min(3, st.pouch[ME] || 3),
      myCall: null,
      verdict: null,
      revealAt: 0,
      chain: [],
    })
    // Bots seal their moves after a moment's thought.
    for (const seat of st.finalists) {
      if (seat === ME) continue
      later(2.5 + Math.random() * 4, () => {
        if (get().phase !== 'choosing') return
        const s2 = get()
        const other = s2.finalists.find((x) => x !== seat)!
        botMoves.set(seat, { hide: botHide(s2.pouch[seat], s2.pouch[other]), call: Math.random() < 0.5 ? 'odd' : 'even' })
        const locked = [...s2.locked]
        locked[seat] = true
        set({ locked })
        maybeResolve()
      })
    }
    later(CHOOSE_S, () => {
      const s2 = get()
      if (s2.phase !== 'choosing' || !playing() || s2.locked[ME]) return
      // Out of time: the contract fills a random move for you.
      if (s2.myCall === null) set({ myCall: Math.random() < 0.5 ? 'odd' : 'even' })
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
    const move = (seat: number) => (seat === ME ? { hide: st.myHide, call: st.myCall ?? 'odd' } : botMoves.get(seat)!)
    const hidden = Math.max(1, Math.min(move(st.hider).hide, st.pouch[st.hider]))
    const call = move(st.guesser).call
    const right = (hidden % 2 === 1 ? 'odd' : 'even') === call
    const paid = right ? hidden : Math.min(hidden, st.pouch[st.guesser])
    const verdict: Verdict = { hider: st.hider, guesser: st.guesser, hidden, call, right, paid }
    step(4, 'active')
    go('reveal', REVEAL_S, { verdict, revealAt: now() })
    later(REVEAL_S, settle)
  }

  function settle() {
    step(4, 'done')
    const st = get()
    const v = st.verdict!
    const pouch = [...st.pouch]
    const from = v.right ? v.hider : v.guesser
    const to = v.right ? v.guesser : v.hider
    pouch[from] -= v.paid
    pouch[to] += v.paid
    const history = [...st.history, v]
    const [a, b] = st.finalists
    let champion: number | null = null
    let ending: DuelState['ending'] = null
    if (pouch[a] === 0 || pouch[b] === 0) {
      champion = pouch[a] === 0 ? b : a
      ending = 'empty'
    } else if (st.round >= ROUND_CAP) {
      champion = pouch[a] === pouch[b] ? (coin ? a : b) : pouch[a] > pouch[b] ? a : b
      ending = pouch[a] === pouch[b] ? 'coin' : 'cap'
    }
    if (champion !== null) {
      go('results', 0, { pouch, history, champion, ending, chain: [] })
      return
    }
    go('results', RESULTS_S, { pouch, history, chain: [] })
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
    decrypting: false,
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
    setHide: (n) => {
      const st = get()
      if (st.phase !== 'choosing' || st.locked[ME] || st.hider !== ME) return
      set({ myHide: Math.max(1, Math.min(MAX_HIDE, st.pouch[ME], Math.round(n))) })
    },
    setCall: (c) => {
      const st = get()
      if (st.phase !== 'choosing' || st.locked[ME] || st.guesser !== ME) return
      set({ myCall: c })
    },
    lockIn: () => {
      const st = get()
      if (st.phase !== 'choosing' || !playing() || st.locked[ME]) return
      if (st.guesser === ME && st.myCall === null) return
      if (st.online) {
        if (st.sending) return
        set({ sending: true, netError: null })
        const tx = st.hider === ME ? duelHooks.hide!(Math.min(st.myHide, st.pouch[ME])) : duelHooks.guess!(st.myCall === 'odd')
        // A failure after the round moved on (deadline auto-move) isn't worth showing.
        tx.then(() => get().netLocked(ME)).catch((e: Error) => set({ sending: false, netError: get().phase === 'choosing' && get().round === st.round ? e.message : null }))
        return
      }
      const locked = [...st.locked]
      locked[ME] = true
      set({ locked })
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
      const pouch = o.pouch ?? st.pouch
      go('choosing', Math.max(3, o.deadline - Date.now() / 1000), {
        round: o.round,
        hider: o.hider,
        guesser: o.guesser,
        pouch,
        locked: Array(8).fill(false),
        myHide: Math.min(3, pouch[ME] || 3),
        myCall: null,
        verdict: null,
        revealAt: 0,
        chain: [],
        sending: false,
        netError: null,
        settled: false,
      })
      // The bot's move is sealed on-chain with yours; show it "thinking" for a moment.
      for (const seat of st.finalists) {
        if (!st.isBot[seat]) continue
        if (o.instant) get().netLocked(seat)
        else later(2.5 + Math.random() * 4, () => get().netLocked(seat))
      }
    },
    netLocked: (seat) => {
      const st = get()
      if (st.phase !== 'choosing' || st.locked[seat]) return
      const locked = [...st.locked]
      locked[seat] = true
      set({ locked, ...(seat === ME ? { sending: false } : {}) })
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
    netDecrypting: () => {
      set({ decrypting: true })
      step(4, 'active')
    },
    netRevealed: (r) => {
      const st = get()
      if (st.phase !== 'stepping' && st.phase !== 'checking') return
      clearTimers()
      const [a, b] = st.finalists
      const other = (s: number) => (s === a ? b : a)
      let paid = 3
      let hidden = 3
      let call: Call = 'odd'
      if (r.myPouch !== null && playing()) {
        paid = Math.abs(r.myPouch - st.pouch[ME])
        hidden = st.hider === ME && st.locked[ME] ? Math.max(1, Math.min(st.myHide, st.pouch[ME])) : paid
        if (st.guesser === ME && st.myCall) call = st.myCall
        else call = (hidden % 2 === 1) === r.right ? 'odd' : 'even'
      } else {
        call = r.right ? 'odd' : 'even'
        hidden = r.right ? 3 : 2
        paid = Math.min(hidden, st.pouch[st.guesser], st.pouch[st.hider])
      }
      const verdict: Verdict = { hider: st.hider, guesser: st.guesser, hidden: Math.max(hidden, paid), call, right: r.right, paid }
      set({ decrypting: false })
      step(4, 'done')
      go('reveal', REVEAL_S, { verdict, revealAt: now() })
      later(REVEAL_S, () => {
        const s2 = get()
        const pouch = [...s2.pouch]
        if (r.myPouch !== null && playing()) {
          pouch[ME] = r.myPouch
          pouch[other(ME)] = 2 * START_MARBLES - r.myPouch
        } else {
          const from = r.right ? verdict.hider : verdict.guesser
          pouch[from] -= paid
          pouch[other(from)] += paid
        }
        const history = [...s2.history, verdict]
        if (r.champion !== null) {
          const ending = r.emptied ? 'empty' : pouch[a] === pouch[b] && playing() ? 'coin' : 'cap'
          go('results', 0, { pouch, history, champion: r.champion, ending, chain: [] })
          return
        }
        go('results', RESULTS_S, { pouch, history, chain: [] })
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

// ---- what each container shows, moment by moment ------------------------------------------
export interface Display {
  jar: Record<number, number>
  vault: Record<number, number>
  /** 0 = shut, 1 = open. */
  open: Record<number, number>
}

const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k))

export function display(st: DuelState, t = now()): Display {
  const [a, b] = st.finalists
  const d: Display = { jar: { [a]: st.pouch[a], [b]: st.pouch[b] }, vault: { [a]: 0, [b]: 0 }, open: { [a]: 0, [b]: 0 } }
  const active = st.phase === 'choosing' || st.phase === 'stepping' || st.phase === 'checking'
  // Your own hide, in your private view, as you set it.
  if (active && st.hider === ME) {
    const n = Math.min(st.myHide, st.pouch[ME])
    d.vault[ME] = n
    d.jar[ME] -= n
  }
  if (st.phase === 'reveal' && st.verdict) {
    const v = st.verdict
    const k = t - st.revealAt
    d.open[v.hider] = ease((k - OPEN_AT) / 0.7)
    if (k >= OPEN_AT || v.hider === ME) {
      d.vault[v.hider] = v.hidden
      d.jar[v.hider] = st.pouch[v.hider] - v.hidden
    }
    if (k >= TRANSFER_AT) {
      d.vault[v.hider] = 0
      if (v.right) {
        d.jar[v.guesser] = st.pouch[v.guesser] + v.hidden
      } else {
        d.jar[v.hider] = st.pouch[v.hider] + v.paid
        d.jar[v.guesser] = st.pouch[v.guesser] - v.paid
      }
    }
  }
  return d
}

if (import.meta.env.DEV) (window as unknown as { __duel: typeof useDuel }).__duel = useDuel
