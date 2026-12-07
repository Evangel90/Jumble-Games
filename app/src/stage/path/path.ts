import { create } from 'zustand'
import { ME } from '../trapdoor/round'
import type { ChainStep } from '../trapdoor/round'
import { useShow } from '../show'
import { CHOOSE_S as CHOOSE_DEFAULT, TIME_UP, canStillSend, isLate, onlineClock } from '../clock'

/**
 * Game 2 director, simulated (D35). Every phase mirrors the planned chain flow:
 * step tx with an encrypted column (~10 s to mine) → the contract checks it against the
 * encrypted path → the KMS decrypts one yes/no per player → reveal.
 *
 * Rules (D35, D52):
 * - 8 columns × 5 rows of pillars. Each row hides 2 safe pillars side by side (a band). The
 *   band shifts at most 2 columns from one row to the next.
 * - Every round each player picks a pillar in their next row. Safe: step across. Miss: the
 *   pillar crumbles, the cable catches you, you stay on your row (D7), and you alone learn
 *   which side the path is on (the hint).
 * - Columns are private. Everyone sees rows (who advanced), nobody sees columns.
 * - One private scan per player per game: test a pillar without stepping on it.
 * - The first 2 across go to Game 3. After 10 rounds, the furthest go (ties: random priority).
 */

export const PCOLS = 8
export const PROWS = 5
export const ROUND_CAP = 10
export const TO_GAME3 = 2
/** Safe pillars per row: the band's first column and the one to its right. */
export const SAFE_W = 2
/** Possible first columns of a band (0..STARTS−1). */
export const STARTS = PCOLS - SAFE_W + 1
export const DRIFT = 2
/** Is `col` on a band that starts at `start`? */
export const onBand = (start: number, col: number) => col >= start && col < start + SAFE_W

export const COL_GAP = 1.3
export const ROW_GAP = 2.3
/** Front edge of the start platform. */
export const START_Z = 7.4
export const rowZ = (r: number) => START_Z - 1.55 - r * ROW_GAP
export const colX = (c: number) => (c - (PCOLS - 1) / 2) * COL_GAP
/** Back edge of the finish platform's front (the far side of the gap). */
export const FINISH_Z = rowZ(PROWS - 1) - 1.55
/** Opponents' single-file runways beside your field (D36), in slot order. */
export const RUNWAY_X = [-8.2, 8.2, -10.4, 10.4]
/** Half-width of the chasm (and of the platforms that bridge it). */
export const CHASM_HALF_W = 12
export const START_STAND_Z = START_Z + 1.1
export const FINISH_STAND_Z = FINISH_Z - 1.4
/** A miss: seconds of wobble on the pillar before it shatters. */
export const MISS_HANG = 0.45

/** Watching (you didn't make Game 2): the four runways stand side by side, centre stage, where your field would be. */
export const WATCH_X = [-4.5, -1.5, 1.5, 4.5]
/** You're not one of the runners: you're in the audience for this game. */
export const watching = (runners: number[]) => !runners.includes(ME)

/** Who crosses a runway (everyone but you; everyone if you're watching), and where. */
export function runwayOf(seat: number, runners: number[]): number | null {
  if (watching(runners)) return WATCH_X[runners.indexOf(seat)] ?? WATCH_X[0]
  if (seat === ME) return null
  const others = runners.filter((s) => s !== ME)
  return RUNWAY_X[others.indexOf(seat)] ?? RUNWAY_X[0]
}

const params = new URLSearchParams(window.location.search)
const CHOOSE_S = Number(params.get('choose') ?? CHOOSE_DEFAULT)
const INTRO_S = 15
/** Step tx sent → mined. */
export const STEP_S = 3.2
/** Mined → KMS decrypt of the four yes/no answers. */
export const CHECK_S = 7
const BEAT = 3.1
/** Extra suspense before your own result. */
const YOU_EXTRA = 1.6
const RESULTS_S = 7
/** Online, a round with only bots left to step: seconds on "choosing" while they're seen stepping out. */
export const BOTS_ONLY_S = 6.5
export const SCAN_S = 4.5
/** Can't start a scan with less than this left on the clock. */
export const SCAN_MIN_LEFT = 7
/** Online a scan is an encrypt + transaction + private decrypt: it needs longer (the clock waits for one in flight). */
export const scanMinLeft = (online: boolean) => (online ? 12 : SCAN_MIN_LEFT)

export type PathPhase = 'loading' | 'intro' | 'choosing' | 'stepping' | 'checking' | 'reveal' | 'results'

/**
 * What *you* know privately about one pillar. A pillar that crumbled under you also carries
 * your hint once it's decrypted: the path is to its `left` or to its `right`.
 */
export type Known = 'crumbled' | 'left' | 'right' | 'scanSafe' | 'scanUnsafe' | 'trail'
export const isMiss = (k: Known | undefined) => k === 'crumbled' || k === 'left' || k === 'right'
export const key = (row: number, col: number) => `${row}:${col}`

interface PathState {
  phase: PathPhase
  phaseAt: number
  phaseLength: number
  round: number
  game: number
  loaded: boolean

  runners: number[]
  /** Rows crossed, per seat (0 = start platform, 5 = across). -1 = not in Game 2. */
  row: number[]
  /** Round in which a seat got across (0 = not yet). */
  acrossIn: number[]
  /** Sent their step this round (public: a tx is visible, its column is not). */
  locked: boolean[]
  scanUsed: boolean[]
  /** Last scan by anyone, for the LED wall's "SCAN USED" flash (public fact). */
  scanFlash: { seat: number; at: number } | null

  // ---- your private view --------------------------------------------------------------
  myPick: number | null
  hover: number | null
  /** Your column on each row you've crossed. */
  trail: number[]
  known: Map<string, Known>
  scanning: { row: number; col: number; at: number } | null
  /** Result of your last scan, for the prompt. */
  lastScan: { col: number; safe: boolean } | null

  // ---- the round's verdict ------------------------------------------------------------
  advanced: boolean[]
  revealOrder: number[]
  revealed: number
  revealedAt: number
  /** performance.now()/1000 when each seat's verdict was shown (this round). */
  revealAt: number[]
  /** Your step this round (column), kept for the crumble animation. */
  myStep: number | null
  /** Your hint for a round's step, decrypted for you alone: is the path to the right of it? */
  myHint: { round: number; right: boolean } | null
  /** Your last miss, so a hint that decrypts after the reveal still lands on the right pillar. */
  lastMiss: { round: number; row: number; col: number } | null

  advancing: number[] | null
  /** The path, public once Game 2 is over (the reveal). */
  shownPath: number[] | null
  chain: ChainStep[]

  // ---- online (Sepolia) ----
  online: boolean
  isBot: boolean[]
  /** Your step / scan transaction is on its way. */
  sending: boolean
  netError: string | null
  /** Results are on screen and the next round may open. */
  settled: boolean

  goOnline: (isBot: boolean[]) => void
  netOpen: (o: { round: number; deadline: number; stepping: boolean[]; rows: number[]; instant?: boolean }) => void
  netStepped: (seat: number) => void
  netScanned: (seat: number) => void
  netResolved: () => void
  netRevealed: (r: { advanced: boolean[]; rows: number[]; advancing: number[] | null }) => void
  netPath: (path: number[]) => void
  netHint: (round: number, right: boolean) => void
  setMyStep: (col: number) => void

  setLoaded: () => void
  ready: () => void
  skipIntro: () => void
  setHover: (col: number | null) => void
  pick: (col: number) => void
  scan: () => void
  lockIn: () => void
  replay: () => void
}

/**
 * Your column on every row you've crossed. Online after a reconnect on another device the
 * real columns are gone (they were private to the browser that played them): fill the gaps
 * with the middle column so you still stand somewhere sensible.
 */
export function padTrail(trail: number[], rowsCrossed: number) {
  const t = [...trail]
  for (let r = 0; r < Math.min(rowsCrossed, PROWS); r++) if (t[r] === undefined || t[r] === null || Number.isNaN(t[r])) t[r] = 3
  return t
}

/** Online: the step and scan transactions (set by the chain driver). */
export const pathHooks: {
  step: ((col: number) => Promise<void>) | null
  scan: ((row: number, col: number) => Promise<boolean>) | null
} = { step: null, scan: null }

// ---- hidden simulation state (the chain would hold these encrypted) -----------------
/** The band's first column, per row. */
let path: number[] = []
let priority: number[] = []
/** Each bot's plan: the column it means to try next (as on-chain, HiddenPath._botStep). */
const plans = new Map<number, number>()
const timers: number[] = []
const now = () => performance.now() / 1000
const later = (s: number, fn: () => void) => timers.push(window.setTimeout(fn, s * 1000))
const clearTimers = () => {
  while (timers.length) clearTimeout(timers.pop())
}
const shuffle = <T,>(a: T[]) => {
  const b = [...a]
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[b[i], b[j]] = [b[j], b[i]]
  }
  return b
}

const isSafe = (row: number, col: number) => onBand(path[row], col)

function makePath() {
  const p = [Math.floor(Math.random() * STARTS)]
  for (let r = 1; r < PROWS; r++) {
    const d = Math.floor(Math.random() * (2 * DRIFT + 1)) - DRIFT
    p.push(Math.min(STARTS - 1, Math.max(0, p[r - 1] + d)))
  }
  return p
}

/**
 * A bot's step, the same as the contract's: a random column in round 1; after that the column
 * it planned, landing one to the left or right of it half the time.
 */
function botChoose(seat: number, round: number): number {
  const plan = plans.get(seat)
  if (round === 1 || plan === undefined) return Math.floor(Math.random() * PCOLS)
  const left = Math.random() < 0.5 ? 1 : 0
  const t = plan + (Math.random() < 0.5 ? 1 : 0)
  return Math.max(t, left) - left
}

/** Held: try that column again on the next row. Missed: move 2 columns towards the path. */
function botLearn(seat: number, row: number, col: number, safe: boolean) {
  plans.set(seat, safe ? col : col < path[row] ? col + SAFE_W : col - SAFE_W)
}

const CHAIN = (): ChainStep[] => [
  { label: 'Step sent', detail: 'encrypted column', state: 'pending' },
  { label: 'Mined', detail: '~10 s on Sepolia', state: 'pending' },
  { label: 'Path check', detail: 'on encrypted values', state: 'pending' },
  { label: 'Decrypt', detail: '4 × advanced yes/no', state: 'pending' },
  { label: 'Applied', state: 'pending' },
]

const fresh = (runners: number[]) => ({
  phase: 'loading' as PathPhase,
  phaseAt: now(),
  phaseLength: 0,
  round: 0,
  runners,
  row: Array.from({ length: 8 }, (_, s) => (runners.includes(s) ? 0 : -1)),
  acrossIn: Array(8).fill(0),
  locked: Array(8).fill(false),
  scanUsed: Array(8).fill(false),
  scanFlash: null,
  myPick: null,
  hover: null,
  trail: [] as number[],
  known: new Map<string, Known>(),
  scanning: null,
  lastScan: null,
  advanced: Array(8).fill(false),
  revealOrder: [] as number[],
  revealed: 0,
  revealedAt: 0,
  revealAt: Array(8).fill(0),
  myStep: null,
  myHint: null,
  lastMiss: null,
  advancing: null,
  shownPath: null,
  chain: [] as ChainStep[],
})

export const usePath = create<PathState>((set, get) => {
  const go = (phase: PathPhase, length: number, extra: Partial<PathState> = {}) =>
    set({ phase, phaseAt: now(), phaseLength: length, ...extra })
  const step = (i: number, state: ChainStep['state']) =>
    set({ chain: get().chain.map((s, k) => (k === i ? { ...s, state } : k < i && state === 'active' ? { ...s, state: 'done' } : s)) })
  const playing = () => get().row[ME] >= 0 && get().row[ME] < PROWS

  function startGame() {
    clearTimers()
    path = makePath()
    priority = shuffle([0, 1, 2, 3, 4, 5, 6, 7])
    plans.clear()
    const runners = useShow.getState().runners
    set({ ...fresh(runners), loaded: get().loaded, game: get().game })
    if (import.meta.env.DEV) (window as unknown as { __path: number[] }).__path = path
  }

  function active() {
    const st = get()
    return st.runners.filter((s) => st.row[s] < PROWS)
  }

  function startChoosing() {
    clearTimers()
    const round = get().round + 1
    go('choosing', CHOOSE_S, {
      round,
      locked: Array(8).fill(false),
      advanced: Array(8).fill(false),
      myPick: null,
      hover: null,
      myStep: null,
      revealOrder: [],
      revealed: 0,
      revealAt: Array(8).fill(0),
      lastScan: null,
      chain: [],
    })
    // Bots send their steps one by one. Their columns stay private, only "sent" is public.
    const bots = shuffle(active().filter((s) => s !== ME))
    bots.forEach((seat, k) =>
      later(2.2 + k * 1.3 + Math.random() * 1.2, () => {
        if (get().phase !== 'choosing') return
        botPicks.set(seat, botChoose(seat, round))
        const locked = [...get().locked]
        locked[seat] = true
        set({ locked })
        maybeResolve()
      }),
    )
    // Out of time: a random pillar that could still be safe is sent for you.
    later(CHOOSE_S, () => {
      if (get().phase !== 'choosing') return
      if (playing() && !get().locked[ME]) {
        if (get().myPick === null) set({ myPick: randomOpen() })
        get().lockIn()
      }
    })
  }

  const botPicks = new Map<number, number>()
  const isKnownBad = (row: number, col: number) => {
    const k = get().known.get(key(row, col))
    return isMiss(k) || k === 'scanUnsafe'
  }
  /** A random pillar in your next row that what you know hasn't ruled out. */
  const randomOpen = () => {
    const odds = myOdds(get())
    const all = Array.from({ length: PCOLS }, (_, c) => c)
    const live = all.filter((c) => odds[c] > 0)
    const open = live.length ? live : all.filter((c) => !isKnownBad(get().row[ME], c))
    return open[Math.floor(Math.random() * open.length)]
  }

  function maybeResolve() {
    const st = get()
    if (st.phase !== 'choosing') return
    if (!active().every((s) => st.locked[s])) return
    go('stepping', STEP_S, { chain: CHAIN(), scanning: null })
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
    const advanced = Array(8).fill(false)
    for (const s of active()) {
      const col = s === ME ? st.myPick! : botPicks.get(s)!
      const ok = isSafe(st.row[s], col)
      advanced[s] = ok
      if (s !== ME) botLearn(s, st.row[s], col, ok)
    }
    const order = shuffle(active().filter((s) => s !== ME))
    if (playing()) order.push(ME)
    step(4, 'active')
    // Your hint (simulated; on-chain it is an encrypted comparison only you can decrypt).
    const myHint = playing() ? { round: st.round, right: st.myPick! < path[st.row[ME]] } : null
    go('reveal', 0, { advanced, revealOrder: order, revealed: 0, revealedAt: now(), myStep: playing() ? st.myPick : null, myHint })
    let t = 1.4
    order.forEach((seat, i) => {
      if (seat === ME && i > 0) t += YOU_EXTRA
      later(t, () => revealOne(seat))
      t += BEAT
    })
    later(t + 0.6, settle)
  }

  function revealOne(seat: number) {
    const st = get()
    const row = [...st.row]
    const known = new Map(st.known)
    const trail = [...st.trail]
    const acrossIn = [...st.acrossIn]
    let lastMiss = st.lastMiss
    if (st.advanced[seat]) {
      if (seat === ME) {
        trail[row[seat]] = st.myStep!
        known.set(key(row[seat], st.myStep!), 'trail')
      }
      row[seat] += 1
      if (row[seat] === PROWS) acrossIn[seat] = st.round
    } else if (seat === ME) {
      // The pillar is gone, and the hint (if it has decrypted) says which side the path is on.
      const hint = st.myHint?.round === st.round ? st.myHint : null
      known.set(key(row[seat], st.myStep!), hint ? (hint.right ? 'right' : 'left') : 'crumbled')
      lastMiss = { round: st.round, row: row[seat], col: st.myStep! }
    }
    const revealAt = [...st.revealAt]
    revealAt[seat] = now()
    set({ row, known, trail, acrossIn, revealAt, lastMiss, revealed: st.revealed + 1, revealedAt: now() })
  }

  function settle() {
    step(4, 'done')
    const st = get()
    const across = st.runners.filter((s) => st.row[s] === PROWS)
    const rank = (a: number, b: number) =>
      st.row[b] - st.row[a] ||
      (st.acrossIn[a] || 99) - (st.acrossIn[b] || 99) ||
      priority.indexOf(a) - priority.indexOf(b)
    if (across.length >= TO_GAME3 || st.round >= ROUND_CAP || active().length === 0) {
      const advancing = [...st.runners].sort(rank).slice(0, TO_GAME3)
      go('results', 0, { advancing, shownPath: [...path], chain: [] })
      return
    }
    go('results', RESULTS_S, { chain: [] })
    later(RESULTS_S, startChoosing)
  }

  return {
    ...fresh(useShow.getState().runners),
    game: 1,
    loaded: false,
    online: false,
    isBot: Array.from({ length: 8 }, (_, s) => s !== ME),
    sending: false,
    netError: null,
    settled: false,
    setLoaded: () => {
      if (get().loaded) return
      set({ loaded: true })
      startGame()
    },
    ready: () => {
      if (get().phase !== 'loading') return
      go('intro', INTRO_S)
      // Online, the chain opens round 1; the intro plays until the driver applies it.
      if (!get().online) later(INTRO_S, () => get().phase === 'intro' && startChoosing())
    },
    skipIntro: () => {
      if (get().phase !== 'intro') return
      if (get().online) set({ phaseLength: 0.01, phaseAt: now() - 1 })
      else startChoosing()
    },
    setHover: (hover) => set({ hover }),
    pick: (col) => {
      const st = get()
      if (st.phase !== 'choosing' || !playing() || st.locked[ME]) return
      if (isKnownBad(st.row[ME], col)) return
      set({ myPick: col })
    },
    scan: () => {
      const st = get()
      if (st.phase !== 'choosing' || st.myPick === null || st.scanUsed[ME] || st.scanning || st.locked[ME]) return
      if (st.phaseLength - (now() - st.phaseAt) < scanMinLeft(st.online)) return
      const row = st.row[ME]
      const col = st.myPick
      const scanUsed = [...st.scanUsed]
      scanUsed[ME] = true
      set({ scanning: { row, col, at: now() }, scanUsed, scanFlash: { seat: ME, at: now() } })
      if (st.online) {
        set({ netError: null })
        pathHooks.scan!(row, col)
          .then((safe) => {
            const known = new Map(get().known)
            known.set(key(row, col), safe ? 'scanSafe' : 'scanUnsafe')
            const keep = get().myPick === col && !get().locked[ME]
            set({ known, scanning: null, lastScan: { col, safe }, myPick: safe && keep ? col : keep ? null : get().myPick })
          })
          .catch((e: Error) => {
            const used = /ScanUsed/.test(e.message)
            const scanUsed2 = [...get().scanUsed]
            scanUsed2[ME] = used
            set({ scanning: null, scanUsed: scanUsed2, netError: e.message })
          })
        return
      }
      later(SCAN_S, () => {
        const s2 = get()
        if (!s2.scanning) return
        const safe = isSafe(row, col)
        const known = new Map(s2.known)
        known.set(key(row, col), safe ? 'scanSafe' : 'scanUnsafe')
        set({ known, scanning: null, lastScan: { col, safe }, myPick: safe ? col : null })
      })
    },
    lockIn: () => {
      const st = get()
      if (st.phase !== 'choosing' || st.myPick === null || st.locked[ME] || st.scanning) return
      if (st.online) {
        if (st.sending) return
        const col = st.myPick
        set({ sending: true, netError: null, myStep: col })
        pathHooks.step!(col)
          .then(() => get().netStepped(ME))
          .catch((e: Error) => set({ sending: false, netError: get().phase === 'choosing' && get().round === st.round ? (isLate(e) ? TIME_UP : e.message) : null }))
        return
      }
      const locked = [...st.locked]
      locked[ME] = true
      set({ locked })
      maybeResolve()
    },
    // ---- online: the chain driver feeds these ------------------------------------------------
    goOnline: (isBot) => {
      clearTimers()
      set({ online: true, isBot })
    },
    netOpen: (o) => {
      clearTimers()
      const runners = get().runners
      const row = Array.from({ length: 8 }, (_, s) => (runners.includes(s) ? o.rows[s] : -1))
      const acrossIn = [...get().acrossIn]
      // Only bots left to step: the chain has already resolved this round, so there is no clock to show.
      const humanStepping = runners.some((s) => !get().isBot[s] && o.stepping[s])
      go('choosing', humanStepping ? onlineClock(o.deadline) : BOTS_ONLY_S + 0.5, {
        round: o.round,
        row,
        trail: row[ME] > 0 ? padTrail(get().trail, row[ME]) : get().trail,
        acrossIn,
        locked: Array(8).fill(false),
        advanced: Array(8).fill(false),
        myPick: null,
        hover: null,
        myStep: null,
        revealOrder: [],
        revealed: 0,
        revealAt: Array(8).fill(0),
        lastScan: null,
        chain: [],
        sending: false,
        netError: null,
        settled: false,
      })
      // Bots step at once on-chain; show them "sending" over a few seconds like players.
      const bots = shuffle(runners.filter((s) => get().isBot[s] && o.stepping[s]))
      bots.forEach((seat, k) => {
        const lock = () => {
          if (get().phase !== 'choosing') return
          const locked = [...get().locked]
          locked[seat] = true
          set({ locked })
        }
        if (o.instant) lock()
        else later(1.6 + k * 1.1 + Math.random() * 0.8, lock)
      })
      // Out of time: this browser sends your step (your highlighted pillar, or a random untried one).
      // A scan still in flight is allowed to finish first.
      const timeUp = () => {
        const st = get()
        if (st.phase !== 'choosing' || st.round !== o.round || !playing() || st.locked[ME] || st.sending) return
        if (!canStillSend(o.deadline)) return
        if (st.scanning) return void later(0.5, timeUp)
        if (st.myPick === null) set({ myPick: randomOpen() })
        get().lockIn()
      }
      if (o.deadline > 0) later(get().phaseLength, timeUp)
    },
    netStepped: (seat) => {
      const st = get()
      if (st.phase !== 'choosing' || st.locked[seat]) return
      const locked = [...st.locked]
      locked[seat] = true
      set({ locked, ...(seat === ME ? { sending: false } : {}) })
    },
    netScanned: (seat) => {
      const st = get()
      if (seat === ME || st.scanUsed[seat]) return
      const scanUsed = [...st.scanUsed]
      scanUsed[seat] = true
      set({ scanUsed, scanFlash: { seat, at: now() } })
    },
    setMyStep: (col) => set({ myStep: col, myPick: col }),
    netResolved: () => {
      const st = get()
      if (st.phase !== 'choosing') return
      clearTimers()
      const locked = st.runners.map(() => true)
      void locked
      go('stepping', STEP_S, { chain: CHAIN(), scanning: null, locked: Array.from({ length: 8 }, (_, s) => st.runners.includes(s) && st.row[s] < PROWS) })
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
      const movers = st.runners.filter((s) => st.row[s] >= 0 && st.row[s] < PROWS)
      const order = shuffle(movers.filter((s) => s !== ME))
      if (movers.includes(ME)) order.push(ME)
      step(4, 'active')
      go('reveal', 0, { advanced: r.advanced, revealOrder: order, revealed: 0, revealedAt: now() })
      let t = 1.4
      order.forEach((seat, i) => {
        if (seat === ME && i > 0) t += YOU_EXTRA
        later(t, () => {
          const s2 = get()
          // Your step column may be unknown (auto-step before it decrypted): skip your trail mark.
          if (seat === ME && s2.myStep === null) {
            const row = [...s2.row]
            const acrossIn = [...s2.acrossIn]
            if (s2.advanced[ME]) row[ME] += 1
            if (row[ME] === PROWS) acrossIn[ME] = s2.round
            const revealAt = [...s2.revealAt]
            revealAt[ME] = now()
            set({ row, acrossIn, revealAt, trail: padTrail(s2.trail, row[ME]), revealed: s2.revealed + 1, revealedAt: now() })
          } else revealOne(seat)
        })
        t += BEAT
      })
      later(t + 0.6, () => {
        step(4, 'done')
        // The chain's rows are the truth (covers anything the animation skipped).
        const row = get().runners.reduce((acc, s) => ((acc[s] = r.rows[s]), acc), Array(8).fill(-1) as number[])
        const trail = row[ME] > 0 ? padTrail(get().trail, row[ME]) : get().trail
        if (r.advancing) {
          go('results', 0, { row, trail, advancing: r.advancing, chain: [] })
        } else {
          go('results', RESULTS_S, { row, trail, chain: [] })
          later(3.5, () => set({ settled: true }))
        }
      })
    },
    netPath: (p) => set({ shownPath: p }),
    netHint: (round, right) => {
      const st = get()
      set({ myHint: { round, right } })
      // Decrypted after your miss was already shown: put it on that pillar now.
      const m = st.lastMiss
      if (m && m.round === round && st.known.get(key(m.row, m.col)) === 'crumbled') {
        const known = new Map(st.known)
        known.set(key(m.row, m.col), right ? 'right' : 'left')
        set({ known })
      }
    },
    replay: () => {
      startGame()
      set({ game: get().game + 1 })
      go('intro', 4)
      later(4, startChoosing)
    },
  }
})

if (import.meta.env.DEV) (window as unknown as { __pathStore: typeof usePath }).__pathStore = usePath

// ---- your odds: what you can deduce, made visible ----------------------------------------
/** Drift from one row's band start to the next, as the path generator does it (clamped). */
function drift(prob: number[]) {
  const next = Array(STARTS).fill(0)
  for (let s = 0; s < STARTS; s++) {
    if (!prob[s]) continue
    for (let d = -DRIFT; d <= DRIFT; d++) next[Math.min(STARTS - 1, Math.max(0, s + d))] += prob[s] / (2 * DRIFT + 1)
  }
  return next
}

/** Does a band starting at `s` agree with what you know about the pillar at `col`? */
function agrees(s: number, col: number, k: Known) {
  if (k === 'trail' || k === 'scanSafe') return onBand(s, col)
  if (k === 'left') return s + SAFE_W - 1 < col
  if (k === 'right') return s > col
  return !onBand(s, col)
}

/**
 * For each pillar in your next row: the chance it's safe, given only what *you* know
 * (your own steps, misses, hints and scan). A forward filter over the band's hidden start.
 */
export function myOdds(st: Pick<PathState, 'row' | 'known'>): number[] {
  const target = st.row[ME]
  if (target < 0 || target >= PROWS) return Array(PCOLS).fill(0)
  let prob: number[] = Array(STARTS).fill(1)
  for (let r = 0; r <= target; r++) {
    if (r > 0) prob = drift(prob)
    for (let col = 0; col < PCOLS; col++) {
      const k = st.known.get(key(r, col))
      if (!k) continue
      for (let s = 0; s < STARTS; s++) if (!agrees(s, col, k)) prob[s] = 0
    }
    const total = prob.reduce((a, b) => a + b, 0)
    // Contradictory memory (e.g. a trail padded after a reconnect on another device): start this row afresh.
    prob = total > 0 ? prob.map((v) => v / total) : Array(STARTS).fill(1 / STARTS)
  }
  return Array.from({ length: PCOLS }, (_, col) => prob.reduce((a, v, s) => a + (onBand(s, col) ? v : 0), 0))
}
