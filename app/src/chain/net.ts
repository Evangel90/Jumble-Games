import { create } from 'zustand'
import { decodeEventLog, type Abi, type Address, type Hex } from 'viem'
import { ADDR, DEPLOY_BLOCK, chainNow, publicClient } from './config'
import { coverDuelAbi, hiddenPathAbi, trapdoorFloorAbi, tournamentAbi } from './abi'
import { RoomPoller, type RoomEvent } from './logs'
import { useLedger } from './ledger'
import { burnerAccount, useSession } from './session'
import { send, sendIdempotent, TxError } from './tx'
import { decryptPublic } from './zama'
import { acquire, whenTaken } from './tabLock'

/**
 * Online play: one Tournament room on Sepolia. This store knows the room (seats, stage, who's
 * alive) and runs the two chores any browser in the room may do:
 *  - the reveal worker: when a game queues a reveal, fetch the KMS-signed decryption from the
 *    relayer and send finalize (staggered by seat, so usually only one browser pays);
 *  - the deadline keeper: after a deadline, call advance() so an absent player never freezes it.
 * Game drivers subscribe to `onEvents` for their contract's events.
 */
export type NetMode = 'practice' | 'online'
export const STAGE_LOBBY = 0
export const STAGE_FINISHED = 4

export interface RoomInfo {
  host: Address
  stage: number
  stageStarted: boolean
  alive: number
  botMask: number
  deadline: number
  players: Address[]
}

interface NetState {
  mode: NetMode
  roomId: bigint | null
  /** Your seat in the room (−1 if not seated). */
  seat: number
  room: RoomInfo | null
  practice: boolean
  busy: string | null
  error: string | null
  /** Seats whose players are humans (not bots). */
  humans: () => number[]
  createRoom: () => Promise<void>
  /** `onRoom` runs as soon as the room number is known, before the show attaches to it. */
  createPractice: (stage: 1 | 2 | 3, onRoom?: (id: bigint) => void) => Promise<void>
  joinRoom: (id: bigint) => Promise<void>
  startRoom: () => Promise<void>
  /** Re-attach to a room you're already seated in (reload, another device). */
  attach: (id: bigint) => Promise<void>
  leave: () => void
  /** Stop polling and chores but remember the room (another tab took over this key). */
  suspend: () => void
  refreshRoom: () => Promise<void>
}

const listeners = new Set<(groups: RoomEvent[][]) => void>()
/** Game drivers: receive every new event batch for the room. */
export function onEvents(fn: (groups: RoomEvent[][]) => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

let poller: RoomPoller | null = null
let chores = 0
/** Every event group of the room read so far, in chain order (a driver that starts late replays it). */
let history: RoomEvent[][] = []
export const eventHistory = () => history

const ROOM_KEY = 'jumble.room'

async function readRoom(id: bigint): Promise<RoomInfo> {
  const r = (await publicClient.readContract({ address: ADDR.tournament, abi: tournamentAbi as Abi, functionName: 'getRoom', args: [id] })) as readonly [
    Address,
    number,
    boolean,
    number,
    number,
    bigint,
    readonly Address[],
  ]
  return { host: r[0], stage: Number(r[1]), stageStarted: r[2], alive: Number(r[3]), botMask: Number(r[4]), deadline: Number(r[5]), players: [...r[6]] }
}

/** Your seat as the room's own player list has it (−1: not seated). */
const seatIn = (room: RoomInfo, who: Address) => room.players.findIndex((p) => p.toLowerCase() === who.toLowerCase())

async function seatOf(id: bigint, who: Address) {
  const r = (await publicClient.readContract({ address: ADDR.tournament, abi: tournamentAbi as Abi, functionName: 'seatOf', args: [id, who] })) as readonly [boolean, number]
  return r[0] ? Number(r[1]) : -1
}

function roomFromReceipt(logs: readonly { data: Hex; topics: readonly Hex[]; address: Address }[]): bigint {
  for (const l of logs) {
    if (l.address.toLowerCase() !== ADDR.tournament.toLowerCase()) continue
    try {
      const d = decodeEventLog({ abi: tournamentAbi as Abi, data: l.data, topics: l.topics as [Hex, ...Hex[]] })
      if (d.eventName === 'RoomCreated') return (d.args as unknown as { roomId: bigint }).roomId
    } catch {
      /* other event */
    }
  }
  throw new Error('Room id not found in the receipt')
}

const startKey = (id: bigint) => `jumble.room.start.${id}`
function rememberStart(id: bigint, block: bigint) {
  try {
    localStorage.setItem(startKey(id), block.toString())
  } catch {
    /* ignore */
  }
}

/**
 * Where to start reading a room's events: the block it was created in. Public nodes drop old
 * logs, so look back from the head in short spans (newest first) and stop at the first refusal.
 */
async function roomStartBlock(id: bigint) {
  try {
    const saved = localStorage.getItem(startKey(id))
    if (saved) return BigInt(saved)
  } catch {
    /* ignore */
  }
  const head = await publicClient.getBlockNumber()
  const SPAN = 2000n
  try {
    for (let to = head, i = 0; i < 12 && to >= DEPLOY_BLOCK; i++, to -= SPAN) {
      const from = to - SPAN + 1n > DEPLOY_BLOCK ? to - SPAN + 1n : DEPLOY_BLOCK
      const logs = await publicClient.getContractEvents({ address: ADDR.tournament, abi: tournamentAbi as Abi, eventName: 'RoomCreated', args: { roomId: id }, fromBlock: from, toBlock: to })
      if (logs[0]?.blockNumber) {
        rememberStart(id, logs[0].blockNumber)
        return logs[0].blockNumber
      }
    }
  } catch {
    /* pruned or rate-limited: fall through */
  }
  return head - 50n
}

export const useNet = create<NetState>((set, get) => {
  const wrap = async (label: string, fn: () => Promise<void>) => {
    set({ busy: label, error: null })
    try {
      await fn()
    } catch (e) {
      set({ error: e instanceof TxError ? e.message : (e as Error).message })
    } finally {
      set({ busy: null })
    }
  }

  async function begin(id: bigint, practice: boolean) {
    const me = burnerAccount().address
    // Straight after joining, a node that is a block behind can still say "not seated": ask again
    // rather than start the show as the wrong player.
    let room = await readRoom(id)
    let seat = Math.max(await seatOf(id, me), seatIn(room, me))
    for (let i = 0; i < 6 && seat < 0; i++) {
      await new Promise((r) => setTimeout(r, 1500))
      room = await readRoom(id)
      seat = Math.max(await seatOf(id, me), seatIn(room, me))
    }
    set({ roomId: id, seat, room, practice, mode: 'online' })
    try {
      localStorage.setItem(ROOM_KEY, id.toString())
    } catch {
      /* ignore */
    }
    const url = new URL(window.location.href)
    url.searchParams.set('room', id.toString())
    window.history.replaceState(null, '', url)
    poller?.stop()
    history = []
    // The poller reads from the block the room was made in, so the list is whole after a reload too.
    useLedger.getState().begin(id)
    poller = new RoomPoller(id, await roomStartBlock(id), (groups) => {
      history = history.concat(groups)
      useLedger.getState().add(groups)
      // Tournament events change the room; refresh it before the games see the batch.
      if (groups.some((g) => g.some((e) => e.source === 'tournament'))) void get().refreshRoom()
      listeners.forEach((fn) => fn(groups))
    }).start()
    startChores()
  }

  return {
    mode: 'practice',
    roomId: null,
    seat: -1,
    room: null,
    practice: false,
    busy: null,
    error: null,
    humans() {
      const r = get().room
      if (!r) return []
      return r.players.map((p, i) => (p !== '0x0000000000000000000000000000000000000000' && !(r.botMask & (1 << i)) ? i : -1)).filter((i) => i >= 0)
    },
    createRoom: () =>
      wrap('Creating the room…', async () => {
        const rc = await send({ address: ADDR.tournament, abi: tournamentAbi, functionName: 'createRoom' })
        const id = roomFromReceipt(rc.logs)
        rememberStart(id, rc.blockNumber)
        await begin(id, false)
      }),
    createPractice: (stage, onRoom) =>
      wrap('Setting up your practice room on Sepolia…', async () => {
        const rc = await send({ address: ADDR.tournament, abi: tournamentAbi, functionName: 'createPracticeRoom', args: [stage] })
        const id = roomFromReceipt(rc.logs)
        onRoom?.(id)
        rememberStart(id, rc.blockNumber)
        await begin(id, true)
      }),
    joinRoom: (id) =>
      wrap('Taking a seat…', async () => {
        const me = burnerAccount().address
        if ((await seatOf(id, me)) < 0) await send({ address: ADDR.tournament, abi: tournamentAbi, functionName: 'joinRoom', args: [id] })
        await begin(id, false)
      }),
    startRoom: () =>
      wrap('Starting the show…', async () => {
        await send({ address: ADDR.tournament, abi: tournamentAbi, functionName: 'startRoom', args: [get().roomId] })
        await get().refreshRoom()
      }),
    attach: (id) => wrap('Reconnecting…', () => begin(id, false)),
    leave() {
      poller?.stop()
      poller = null
      history = []
      clearInterval(chores)
      try {
        localStorage.removeItem(ROOM_KEY)
      } catch {
        /* ignore */
      }
      // An invite link (?room=N) would put this tab straight back in the room on the next load.
      const url = new URL(window.location.href)
      if (url.searchParams.has('room')) {
        url.searchParams.delete('room')
        window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
      }
      useLedger.getState().end()
      set({ mode: 'practice', roomId: null, seat: -1, room: null, error: null })
    },
    suspend() {
      poller?.stop()
      poller = null
      clearInterval(chores)
    },
    async refreshRoom() {
      const id = get().roomId
      if (id === null) return
      try {
        const room = await readRoom(id)
        // Seats never change hands, so once the room lists you, that is your seat.
        const mine = seatIn(room, burnerAccount().address)
        set(mine >= 0 ? { room, seat: mine } : { room })
      } catch {
        /* keep */
      }
    },
  }
})

export function savedRoom(): bigint | null {
  const q = new URLSearchParams(window.location.search).get('room')
  try {
    const v = q ?? localStorage.getItem(ROOM_KEY)
    return v ? BigInt(v) : null
  } catch {
    return null
  }
}

// ---- chores: reveal worker + deadline keeper ------------------------------------------------
const GAMES: { stage: number; address: Address; abi: Abi; phaseIndex: number; picking: number }[] = [
  { stage: 1, address: ADDR.floor, abi: trapdoorFloorAbi as Abi, phaseIndex: 0, picking: 1 },
  { stage: 2, address: ADDR.path, abi: hiddenPathAbi as Abi, phaseIndex: 0, picking: 1 },
  { stage: 3, address: ADDR.duel, abi: coverDuelAbi as Abi, phaseIndex: 0, picking: 1 },
]
const BENIGN = ['AlreadyFinalized', 'UnknownNonce', 'NothingPending', 'DeadlineNotPassed', 'NotPicking', 'NotPlaying', 'PickingClosed', 'PlayingClosed']

let working = false
const doneNonces = new Set<string>()

/** My place in line among the room's humans (0 = first to act). */
function rank() {
  const st = useNet.getState()
  const hs = st.humans()
  const i = hs.indexOf(st.seat)
  return i < 0 ? hs.length : i
}

function startChores() {
  clearInterval(chores)
  chores = window.setInterval(() => void chore(), 3000)
}

async function chore() {
  const st = useNet.getState()
  // Only a seated player's browser does the room's chores (a visitor's wallet may be empty).
  if (working || st.roomId === null || !st.room || st.seat < 0) return
  const id = st.roomId
  const game = GAMES.find((g) => g.stage === st.room!.stage)
  if (!game) return
  working = true
  try {
    // 1. A reveal waiting for finalize?
    const [nonce, open, handles] = (await publicClient.readContract({
      address: game.address,
      abi: game.abi,
      functionName: 'pendingReveal',
      args: [id],
    })) as readonly [bigint, boolean, readonly Hex[]]
    const key = `${game.stage}:${nonce}`
    if (open && !doneNonces.has(key)) {
      const since = revealSeen.get(key) ?? (revealSeen.set(key, chainNow()), chainNow())
      // First human in line goes at once; the others step in if it's still open later.
      if (chainNow() - since >= rank() * 20) {
        const r = await decryptPublic([...handles])
        const still = (await publicClient.readContract({ address: game.address, abi: game.abi, functionName: 'pendingReveal', args: [id] })) as readonly [bigint, boolean]
        if (still[1] && still[0] === nonce) {
          await sendIdempotent(
            { address: game.address, abi: game.abi, functionName: 'finalize', args: [id, nonce, r.abiEncodedClearValues, r.decryptionProof] },
            BENIGN,
          )
        }
        doneNonces.add(key)
      }
      return
    }
    // 2. A deadline passed with the round still open?
    const room = st.room
    if (room.deadline > 0 && chainNow() > room.deadline + 4 + rank() * 20) {
      const g = (await publicClient.readContract({ address: game.address, abi: game.abi, functionName: 'getGame', args: [id] })) as readonly unknown[]
      if (Number(g[game.phaseIndex]) === game.picking) {
        await sendIdempotent({ address: game.address, abi: game.abi, functionName: 'advance', args: [id] }, BENIGN)
        await useNet.getState().refreshRoom()
      }
    }
  } catch (e) {
    console.warn('chore failed', e)
  } finally {
    working = false
  }
}
const revealSeen = new Map<string, number>()

/** Low balance warning helper for the HUD. */
export const lowFunds = () => {
  const s = useSession.getState()
  return s.status === 'ready' && s.balance < 800_000_000_000_000n
}

// One tab per game key: take the lock when a key is ready; stop everything if another tab takes it.
whenTaken(() => useNet.getState().suspend())
useSession.subscribe((s, prev) => {
  if (s.status === 'ready' && s.burner && (prev.status !== 'ready' || prev.burner !== s.burner)) void acquire(s.burner)
})
{
  const s = useSession.getState()
  if (s.status === 'ready' && s.burner) void acquire(s.burner)
}

if (import.meta.env.DEV) (window as unknown as { __net: typeof useNet }).__net = useNet

// Dev only: this module holds the live room (poller, chores, seat). Hot-swapping it, or anything
// it depends on, under a running game leaves the page half-connected, so reload instead: the
// reload re-attaches to the room by itself.
if (import.meta.hot) import.meta.hot.accept(() => window.location.reload())
