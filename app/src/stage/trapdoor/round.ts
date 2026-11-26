import { create } from 'zustand'
import { SEATS } from '../../scene/jumbler/seats'

/**
 * Game 1 director, simulated. No chain yet: every phase and timing mirrors what the real
 * flow will do (D25): pick tx (~10 s to mine) → Zama decrypt (~10 s) → optimistic
 * reveal → background finalize.
 *
 * Rules (DECISIONS D3, D5, D27):
 * - The floor persists across rounds. Every round adds fresh trapdoors (each tile ~1 in 8),
 *   even under tiles that were safe last round.
 * - At the verdict every pick is public. Fallers' trapdoors open and stay open: holes
 *   can't be picked again.
 * - Fresh trapdoors: each tile ~1 in 8 per round, ~1 in 4 from round 3 (D31).
 * - Rounds continue while more than 4 survive; exactly 4 ends Game 1. If a round would leave
 *   fewer than 4, that round's fallers are held on their shut trapdoors and the second-chance
 *   wheel (Zama randomness, decrypted with the verdict) picks who fills the empty places.
 *   The rest drop (D30). Nobody climbs back out.
 */

export const CAST = [
  { id: 'dami', name: 'Dami' },
  { id: 'rosa', name: 'Rosa' },
  { id: 'kenji', name: 'Kenji' },
  { id: 'aisha', name: 'Aisha' },
  { id: 'bjorn', name: 'Bjorn' },
  { id: 'priya', name: 'Priya' },
  { id: 'marcus', name: 'Marcus' },
  { id: 'lena', name: 'Lena' },
].map((c, seat) => ({ ...SEATS[seat], seatName: SEATS[seat].name, ...c, seat }))

export const HOST_ID = 'mixamo_ch06'
export const COLS = 4
export const ROWS = 8
export const TILE_COUNT = COLS * ROWS
/** Round from which trapdoors come in twice as fast (D31). */
export const ESCALATE_ROUND = 3
/** Chance a tile gets a fresh trapdoor this round: AND of 3 random bits, then of 2 (D3, D31). */
export const trapChance = (round: number) => (round >= ESCALATE_ROUND ? 1 / 4 : 1 / 8)
export const ADVANCE = 4

const params = new URLSearchParams(window.location.search)
export const ME = Math.min(7, Math.max(0, Number(params.get('seat') ?? 0)))
const WAIT_S = Number(params.get('wait') ?? 20)
const CHOOSE_S = Number(params.get('choose') ?? 30)
/** Seconds between reveals. Long enough for a commentary line to land. */
const BEAT = Number(params.get('beat') ?? 3.1)
/** After the verdict: a beat for the call before the first reveal (bots are already on their tiles). */
export const WALKOUT_S = 2.6
/** Second-chance wheel timeline (seconds into the 'rescue' phase). */
export const WHEEL_LEAD = 4.2
export const SPIN_S = 5
export const SPIN_LAND = 3.6
const wheelLength = (spins: number) => WHEEL_LEAD + (spins - 1) * SPIN_S + SPIN_LAND + 1.4 + 3.6
/** Results between rounds: long enough for the booth to finish, then the next round starts. */
export const RESULTS_S = 13
const INTRO_S = 17

export type Phase = 'loading' | 'intro' | 'choosing' | 'stepping' | 'blackout' | 'reveal' | 'rescue' | 'results'
export type StepState = 'pending' | 'active' | 'done'
export interface ChainStep {
  label: string
  detail?: string
  state: StepState
}

interface RoundState {
  phase: Phase
  /** performance.now()/1000 when the phase started. */
  phaseAt: number
  phaseLength: number
  /** Game 1 round number (1, 2, …). */
  round: number
  /** Increments on "Play again" (a whole new Game 1). */
  game: number

  /** Still in Game 1. */
  alive: boolean[]
  /** Seats playing the current round (alive when it started). */
  inRound: boolean[]
  /** Where each seat stands between rounds: a tile, or -1 = on the ledge. */
  standing: number[]
  /** The encrypted floor (simulated): all trapdoors, opened or not. */
  traps: Set<number>
  /** Opened trapdoors: public, permanent for the rest of Game 1. */
  holes: Set<number>
  /** Trapdoors added this round (for the end-of-game replay). */
  freshThisRound: number

  /** Bots pick in the open (D33): each bot's tile, decided when the round opens. */
  botPlan: number[]
  /** The bot has walked out and its tile is public. */
  committed: boolean[]
  /** All bots have picked: you can lock in. */
  botsDone: boolean
  /** A bot took the tile you had selected (you hadn't locked in yet). */
  bumpedBy: number | null

  myPick: number | null
  hover: number | null
  picks: number[]
  survived: boolean[]
  sealed: boolean[]
  /** Seats in the order they are revealed (you last when you play). */
  revealOrder: number[]
  revealed: number
  /** performance.now()/1000 when `revealed` last changed. */
  revealedAt: number
  /** This round would leave fewer than 4: fallers are held on shut trapdoors for the wheel. */
  hold: boolean
  /** The wheel's picks for the empty places, in spin order (Zama randomness in the real game). */
  rescued: number[]
  /** How many wheel spins have landed. */
  spun: number
  /** The wheel is done: the losers' trapdoors open. */
  dropped: boolean
  /** Game 1 is over: these seats go through to Game 2. */
  advancing: number[] | null
  chain: ChainStep[]
  /** All 3D assets are in; waiting for the player to enter (audio needs a click). */
  loaded: boolean

  setLoaded: () => void
  ready: () => void
  skipIntro: () => void
  setHover: (t: number | null) => void
  pick: (t: number) => void
  lockIn: () => void
  nextRound: () => void
  replay: () => void
}

const now = () => performance.now() / 1000
let generation = 0
const timers: number[] = []
function later(gen: number, s: number, fn: () => void) {
  timers.push(window.setTimeout(() => gen === generation && fn(), s * 1000))
}
function clearTimers() {
  generation++
  while (timers.length) clearTimeout(timers.pop())
}

function shuffle<T>(xs: T[]) {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

const SEATS8 = [...Array(8).keys()]

function freshGame() {
  return {
    round: 1,
    alive: Array(8).fill(true),
    inRound: Array(8).fill(true),
    standing: Array(8).fill(-1),
    traps: new Set<number>(),
    holes: new Set<number>(),
    freshThisRound: 0,
    advancing: null,
    ...freshRoundState(Array(8).fill(true)),
  }
}

function freshRoundState(alive: boolean[]) {
  const playing = SEATS8.filter((s) => alive[s])
  return {
    botPlan: Array(8).fill(-1) as number[],
    committed: Array(8).fill(false) as boolean[],
    botsDone: false,
    bumpedBy: null as number | null,
    myPick: null,
    hover: null,
    picks: Array(8).fill(-1),
    survived: Array(8).fill(true),
    sealed: SEATS8.map((s) => !alive[s]),
    revealOrder: [...shuffle(playing.filter((s) => s !== ME)), ...(alive[ME] ? [ME] : [])],
    revealed: 0,
    revealedAt: 0,
    hold: false,
    rescued: [] as number[],
    spun: 0,
    dropped: false,
    chain: [] as ChainStep[],
  }
}

export const useRound = create<RoundState>((set, get) => {
  const enter = (phase: Phase, phaseLength = 0) => set({ phase, phaseAt: now(), phaseLength })
  const step = (i: number, patch: Partial<ChainStep>) =>
    set({ chain: get().chain.map((s, k) => (k === i ? { ...s, ...patch } : s)) })

  /** This round's batch: fresh trapdoors OR'd into the floor (holes are already traps). */
  function addTrapdoors() {
    const traps = new Set(get().traps)
    let fresh = 0
    for (let t = 0; t < TILE_COUNT; t++) {
      if (!traps.has(t) && Math.random() < trapChance(get().round)) {
        traps.add(t)
        fresh++
      }
    }
    set({ traps, freshThisRound: fresh })
  }

  function startChoosing() {
    const gen = generation
    const { alive } = get()
    const spectating = !alive[ME]
    const length = spectating ? Math.min(10, CHOOSE_S) : CHOOSE_S
    set({ inRound: [...alive] })
    addTrapdoors()
    enter('choosing', length)
    // Bots pick in the open (D33). In the real game their tiles come from public randomness
    // when the round opens; here they walk out one by one in the first few seconds.
    const plan = planBots()
    set({ botPlan: plan })
    const bots = shuffle(SEATS8.filter((s) => s !== ME && alive[s]))
    if (!bots.length) set({ botsDone: true })
    bots.forEach((s, k) => {
      later(gen, 1.4 + k * 0.95 + Math.random() * 0.6, () => {
        const st = get()
        const committed = [...st.committed]
        committed[s] = true
        const sealed = [...st.sealed]
        sealed[s] = true
        const bumped = st.myPick === plan[s]
        if (bumped) sealed[ME] = false
        set({
          committed,
          sealed,
          botsDone: k === bots.length - 1,
          ...(bumped ? { myPick: null, bumpedBy: s } : {}),
        })
      })
    })
    later(gen, length, () => {
      if (get().phase !== 'choosing') return
      if (!spectating && get().myPick === null) get().pick(randomOpenTile(new Set(get().botPlan)))
      lock()
    })
  }

  function randomOpenTile(exclude: Set<number> = new Set()) {
    const open = [...Array(TILE_COUNT).keys()].filter((t) => !get().holes.has(t) && !exclude.has(t))
    return open[Math.floor(Math.random() * open.length)]
  }

  /** Bots' tiles for this round: distinct, never an open hole; some stay on the tile that held. */
  function planBots() {
    const { holes, alive, standing } = get()
    const taken = new Set<number>()
    return SEATS8.map((s) => {
      if (s === ME || !alive[s]) return -1
      const stay = standing[s] >= 0 && !holes.has(standing[s]) && !taken.has(standing[s]) && Math.random() < 0.4
      const t = stay ? standing[s] : randomOpenTile(taken)
      taken.add(t)
      return t
    })
  }

  function resolve() {
    const { traps, myPick, inRound, botPlan } = get()
    const picks = SEATS8.map((s) => (!inRound[s] ? -1 : s === ME ? myPick! : botPlan[s]))
    const survived = SEATS8.map((s) => inRound[s] && !traps.has(picks[s]))
    // Below 4? The wheel's result is drawn now, with the verdict (one decryption batch).
    const fallers = SEATS8.filter((s) => inRound[s] && !survived[s])
    const short = ADVANCE - SEATS8.filter((s) => inRound[s] && survived[s]).length
    const hold = short > 0
    set({ picks, survived, hold, rescued: hold ? shuffle(fallers).slice(0, short) : [] })
  }

  function runChain() {
    const gen = generation
    const minedAt = WAIT_S / 2
    set({
      chain: [
        { label: get().inRound[ME] ? 'Pick sent' : 'Round sent', detail: 'public tile number', state: 'active' },
        { label: 'Mined on Sepolia', state: 'pending' },
        { label: 'Zama decrypting the verdict', detail: 'threshold KMS', state: 'pending' },
        { label: 'KMS signatures verified', detail: 'in your browser', state: 'pending' },
        { label: 'Finalize on-chain', detail: 'background', state: 'pending' },
      ],
    })
    later(gen, 1.2, () => {
      step(0, { state: 'done' })
      step(1, { state: 'active', detail: 'waiting for a block…' })
    })
    later(gen, minedAt, () => {
      step(1, { state: 'done', detail: `block #${12216400 + get().game * 50 + get().round * 7}` })
      step(2, { state: 'active' })
    })
    later(gen, WAIT_S, () => {
      step(2, { state: 'done' })
      step(3, { state: 'done' })
      step(4, { state: 'active' })
      startReveal()
    })
    later(gen, WAIT_S + 13, () => step(4, { state: 'done', detail: 'checkSignatures ✓' }))
  }

  function startReveal() {
    const gen = generation
    resolve()
    const order = get().revealOrder
    const n = order.length
    const youLast = order[n - 1] === ME
    const at = (k: number) => WALKOUT_S + (k - 1) * BEAT + (youLast && k === n ? 1.8 : 0) // drumroll beat
    enter('reveal', at(n) + 4)
    for (let k = 1; k <= n; k++) later(gen, at(k), () => set({ revealed: k, revealedAt: now() }))
    later(gen, at(n) + 4.2, settle)
  }

  /** After the reveals: update the floor and the field, then the wheel / next round / done. */
  function settle() {
    const gen = generation
    const { picks, survived, inRound, holes, standing, alive, hold, rescued } = get()
    const fallers = SEATS8.filter((s) => inRound[s] && !survived[s])
    const survivors = SEATS8.filter((s) => inRound[s] && survived[s])
    const nextStanding = SEATS8.map((s) => (survived[s] && inRound[s] ? picks[s] : standing[s]))
    set({ standing: nextStanding })

    if (!hold) {
      set({ holes: new Set([...holes, ...fallers.map((s) => picks[s])]) })
      if (survivors.length > ADVANCE) {
        set({ alive: SEATS8.map((s) => alive[s] && survivors.includes(s)) })
        enter('results', RESULTS_S)
        later(gen, RESULTS_S, () => get().nextRound())
      } else {
        set({ advancing: survivors, alive: SEATS8.map((s) => survivors.includes(s)) })
        enter('results')
      }
      return
    }
    // Fewer than 4: spin the wheel once per empty place, then the rest drop.
    const n = rescued.length
    enter('rescue', wheelLength(n))
    for (let i = 0; i < n; i++) later(gen, WHEEL_LEAD + i * SPIN_S + SPIN_LAND, () => set({ spun: i + 1 }))
    const dropAt = WHEEL_LEAD + (n - 1) * SPIN_S + SPIN_LAND + 1.4
    later(gen, dropAt, () => {
      const losers = fallers.filter((s) => !rescued.includes(s))
      set({ dropped: true, holes: new Set([...get().holes, ...losers.map((s) => picks[s])]) })
    })
    later(gen, wheelLength(n), () => {
      const advancing = [...survivors, ...rescued]
      set({ advancing, alive: SEATS8.map((s) => advancing.includes(s)) })
      enter('results')
    })
  }

  function lock() {
    if (get().phase !== 'choosing') return
    clearTimers()
    const gen = generation
    set({ sealed: get().sealed.map((v, s) => v || get().inRound[s]) })
    enter('stepping', 2.5)
    runChain()
    later(gen, 2.5, () => enter('blackout', WAIT_S - 2.5))
  }

  return {
    phase: 'loading',
    phaseAt: now(),
    phaseLength: 0,
    game: 1,
    loaded: false,
    ...freshGame(),

    setLoaded() {
      if (!get().loaded) set({ loaded: true })
    },
    ready() {
      if (get().phase !== 'loading') return
      const gen = generation
      enter('intro', INTRO_S)
      later(gen, INTRO_S, () => get().phase === 'intro' && startChoosing())
    },
    skipIntro() {
      if (get().phase !== 'intro') return
      clearTimers()
      startChoosing()
    },
    setHover(t) {
      if (get().hover !== t) set({ hover: t })
    },
    pick(t) {
      const st = get()
      if (st.phase !== 'choosing' || !st.inRound[ME] || st.holes.has(t)) return
      if (st.botPlan.some((b, s) => st.committed[s] && b === t)) return // a bot is standing there
      const sealed = [...st.sealed]
      sealed[ME] = true
      set({ myPick: t, sealed, bumpedBy: null })
    },
    lockIn() {
      if (get().inRound[ME] && (get().myPick === null || !get().botsDone)) return
      lock()
    },
    nextRound() {
      if (get().phase !== 'results' || get().advancing) return
      clearTimers()
      set({ ...freshRoundState(get().alive), round: get().round + 1 })
      startChoosing()
    },
    replay() {
      clearTimers()
      set({ ...freshGame(), game: get().game + 1 })
      startChoosing()
    },
  }
})

export const PITCH = 1.25
export const TILE_SIZE = 1.13
/** z of the row nearest the ledge. */
export const FRONT_Z = ((ROWS - 1) / 2) * PITCH
export const LEDGE_Z = FRONT_Z + PITCH / 2 + 1.15
export const tileCenter = (t: number): [number, number, number] => {
  const col = t % COLS
  const row = Math.floor(t / COLS)
  return [(col - (COLS - 1) / 2) * PITCH, 0, FRONT_Z - row * PITCH]
}
/** The tile whose square contains (x, z), or -1 (ledge, gaps, off the floor). */
export const tileAt = (x: number, z: number) => {
  const col = Math.round(x / PITCH + (COLS - 1) / 2)
  const row = Math.round((FRONT_Z - z) / PITCH)
  if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return -1
  const [cx, , cz] = tileCenter(row * COLS + col)
  return Math.abs(x - cx) < TILE_SIZE / 2 && Math.abs(z - cz) < TILE_SIZE / 2 ? row * COLS + col : -1
}
export const homeOf = (seat: number): [number, number, number] => [(seat - 3.5) * 0.92, 0, LEDGE_Z]

// Dev-only handle for scripted walkthroughs (puppeteer).
if (import.meta.env.DEV) (window as unknown as { __round: typeof useRound }).__round = useRound
