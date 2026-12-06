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
 * Rules:
 * - 8 columns × 5 rows of pillars. Each row has a hidden centre; the pillars within one
 *   column of it are safe (3 per row). The centre drifts at most 2 columns per row and
 *   stays off the edges, so every row has exactly 3 safe pillars.
 * - Every round each player picks a pillar in their next row. Safe: step across. Miss: the
 *   pillar crumbles, the cable catches you, you stay on your row (D7).
 * - Columns are private. Everyone sees rows (who advanced), nobody sees columns.
 * - One private scan per player per game: test a pillar without stepping on it.
 * - The first 2 across go to Game 3. After 8 rounds, the furthest go (ties: random priority).
 */

export const PCOLS = 8
export const PROWS = 5
export const ROUND_CAP = 8
export const TO_GAME3 = 2
/** Safe if |column − centre| ≤ SAFE_HALF. */
export const SAFE_HALF = 1
export const DRIFT = 2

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

/** Who crosses a runway (everyone but you; everyone if you're watching), and where. */
export function runwayOf(seat: number, runners: number[]): number | null {
  if (seat === ME && runners.includes(ME)) return null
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
export const SCAN_S = 4.5
/** Can't start a scan with less than this left on the clock. */
export const SCAN_MIN_LEFT = 7
/** Online a scan is an encrypt + transaction + private decrypt: it needs longer (the clock waits for one in flight). */
export const scanMinLeft = (online: boolean) => (online ? 12 : SCAN_MIN_LEFT)

export type PathPhase = 'loading' | 'intro' | 'choosing' | 'stepping' | 'checking' | 'reveal' | 'results'

/** What *you* know privately about one pillar. */
export type Known = 'crumbled' | 'scanSafe' | 'scanUnsafe' | 'trail'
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
let path: number[] = []
let priority: number[] = []
/** Each bot's private reasoning: the centres still possible for its next row. */
const minds = new Map<number, Set<number>>()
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

const CENTRES = () => new Set([1, 2, 3, 4, 5, 6])
const isSafe = (row: number, col: number) => Math.abs(col - path[row]) <= SAFE_HALF

function makePath() {
  const p = [1 + Math.floor(Math.random() * 6)]
  for (let r = 1; r < PROWS; r++) {
    const d = Math.floor(Math.random() * (2 * DRIFT + 1)) - DRIFT
    p.push(Math.min(6, Math.max(1, p[r - 1] + d)))
  }
  return p
}

/** Columns that cover the most still-possible centres. */
function bestCols(S: Set<number>) {
  const score = Array.from({ length: PCOLS }, (_, c) => [...S].filter((s) => Math.abs(c - s) <= SAFE_HALF).length)
  const top = Math.max(...score)
  return { top, cols: score.map((v, c) => (v === top ? c : -1)).filter((c) => c >= 0), score }
}

function botChoose(seat: number, row: number): { col: number; scanned: boolean } {
  const S = minds.get(seat)!
  let scanned = false
  const st = usePath.getState()
  // Scan when there's a lot of uncertainty, about half the time.
  if (!st.scanUsed[seat] && S.size > 3 && Math.random() < 0.5) {
    scanned = true
    const { cols } = bestCols(S)
    const c = cols[Math.floor(Math.random() * cols.length)]
    if (isSafe(row, c)) for (const s of [...S]) if (Math.abs(c - s) > SAFE_HALF) S.delete(s)
    else for (const s of [...S]) if (Math.abs(c - s) <= SAFE_HALF) S.delete(s)
  }
  if (S.size === 0) for (const s of CENTRES()) S.add(s) // shouldn't happen; stay robust
  const { cols, score } = bestCols(S)
  // Mostly sensible, sometimes a hunch.
  const ok = score.map((v, c) => (v > 0 ? c : -1)).filter((c) => c >= 0)
  const pool = Math.random() < 0.75 ? cols : ok
  return { col: pool[Math.floor(Math.random() * pool.length)], scanned }
}

function botLearn(seat: number, row: number, col: number, safe: boolean) {
  const S = minds.get(seat)!
  if (safe) {
    const here = [...S].filter((s) => Math.abs(col - s) <= SAFE_HALF)
    const next = new Set<number>()
    for (const s of here) for (let d = -DRIFT; d <= DRIFT; d++) next.add(Math.min(6, Math.max(1, s + d)))
    minds.set(seat, next)
  } else {
    for (const s of [...S]) if (Math.abs(col - s) <= SAFE_HALF) S.delete(s)
  }
  void row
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
    minds.clear()
    const runners = useShow.getState().runners
    for (const s of runners) if (s !== ME) minds.set(s, CENTRES())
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
        const { col, scanned } = botChoose(seat, get().row[seat])
        botPicks.set(seat, col)
        const locked = [...get().locked]
        locked[seat] = true
        const scanUsed = [...get().scanUsed]
        if (scanned) scanUsed[seat] = true
        set({ locked, scanUsed, scanFlash: scanned ? { seat, at: now() } : get().scanFlash })
        maybeResolve()
      }),
    )
    // Out of time: a random untried pillar is sent for you (the contract does the same).
    later(CHOOSE_S, () => {
      if (get().phase !== 'choosing') return
      if (playing() && !get().locked[ME]) {
        if (get().myPick === null) {
          const r = get().row[ME]
          const open = Array.from({ length: PCOLS }, (_, c) => c).filter((c) => !isKnownBad(r, c))
          set({ myPick: open[Math.floor(Math.random() * open.length)] })
        }
        get().lockIn()
      }
    })
  }

  const botPicks = new Map<number, number>()
  const isKnownBad = (row: number, col: number) => {
    const k = get().known.get(key(row, col))
    return k === 'crumbled' || k === 'scanUnsafe'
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
    go('reveal', 0, { advanced, revealOrder: order, revealed: 0, revealedAt: now(), myStep: playing() ? st.myPick : null })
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
    if (st.advanced[seat]) {
      if (seat === ME) {
        trail[row[seat]] = st.myStep!
        known.set(key(row[seat], st.myStep!), 'trail')
      }
      row[seat] += 1
      if (row[seat] === PROWS) acrossIn[seat] = st.round
    } else if (seat === ME) {
      known.set(key(row[seat], st.myStep!), 'crumbled')
    }
    const revealAt = [...st.revealAt]
    revealAt[seat] = now()
    set({ row, known, trail, acrossIn, revealAt, revealed: st.revealed + 1, revealedAt: now() })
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
      go('choosing', onlineClock(o.deadline), {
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
        if (st.myPick === null) {
          const r = st.row[ME]
          const open = Array.from({ length: PCOLS }, (_, c) => c).filter((c) => !isKnownBad(r, c))
          set({ myPick: open[Math.floor(Math.random() * open.length)] })
        }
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
const CENTRE_MIN = 1
const CENTRE_MAX = 6
/** Drift from one row's centre to the next, as the path generator does it (clamped). */
function drift(prob: number[]) {
  const next = Array(PCOLS).fill(0)
  for (let c = CENTRE_MIN; c <= CENTRE_MAX; c++) {
    if (!prob[c]) continue
    for (let d = -DRIFT; d <= DRIFT; d++) next[Math.min(CENTRE_MAX, Math.max(CENTRE_MIN, c + d))] += prob[c] / (2 * DRIFT + 1)
  }
  return next
}

/**
 * For each pillar in your next row: the chance it's safe, given only what *you* know
 * (your own steps, misses and scan). A forward filter over the path's hidden centres.
 */
export function myOdds(st: Pick<PathState, 'row' | 'known'>): number[] {
  const target = st.row[ME]
  if (target < 0 || target >= PROWS) return Array(PCOLS).fill(0)
  let prob: number[] = Array.from({ length: PCOLS }, (_, c) => (c >= CENTRE_MIN && c <= CENTRE_MAX ? 1 : 0))
  for (let r = 0; r <= target; r++) {
    if (r > 0) prob = drift(prob)
    for (let col = 0; col < PCOLS; col++) {
      const k = st.known.get(key(r, col))
      if (!k) continue
      const safe = k === 'trail' || k === 'scanSafe'
      for (let c = 0; c < PCOLS; c++) if ((Math.abs(c - col) <= SAFE_HALF) !== safe) prob[c] = 0
    }
    const total = prob.reduce((a, b) => a + b, 0) || 1
    prob = prob.map((v) => v / total)
  }
  return Array.from({ length: PCOLS }, (_, col) =>
    prob.reduce((a, v, c) => a + (Math.abs(c - col) <= SAFE_HALF ? v : 0), 0),
  )
}
