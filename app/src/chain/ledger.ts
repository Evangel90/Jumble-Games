import { create } from 'zustand'
import type { Hex } from 'viem'
import type { RoomEvent } from './logs'

/**
 * Every transaction that touched this room, in chain order, as read back from the contracts'
 * own events (so it lists everyone's moves, the bots' and the reveals too, not just what this
 * browser sent). Shown at the end of the final so anyone can check the game on Sepolia.
 */
export interface LedgerTx {
  tx: Hex
  block: bigint
  game: string
  what: string
}

export const EXPLORER = 'https://sepolia.etherscan.io'
export const txUrl = (tx: string) => `${EXPLORER}/tx/${tx}`
export const addressUrl = (a: string) => `${EXPLORER}/address/${a}`

const GAME: Record<RoomEvent['source'], string> = { tournament: 'Tournament', floor: 'Trapdoor Floor', path: 'Hidden Path', duel: 'Cover Duel' }

/** What happened, most telling first: one transaction often carries several events. */
const WHAT: [string, (a: Record<string, unknown>) => string][] = [
  ['Champion', (a) => `Champion decided: seat ${n(a.seat) + 1}`],
  ['TournamentFinished', () => 'Tournament finished'],
  ['RoomCreated', () => 'Room created'],
  ['SeatTaken', (a) => `Seat ${n(a.seat) + 1} taken`],
  ['StageStarted', (a) => `Stage ${n(a.stage)} started`],
  ['GameOver', () => 'Game over'],
  ['RoundRevealed', (a) => `Round ${n(a.round)}: moves decrypted and revealed`],
  ['WheelSpun', () => 'Wheel spun'],
  ['PathPublished', () => 'Hidden path published'],
  ['PathDrawn', () => 'Hidden path drawn (encrypted)'],
  ['DuelStarted', () => 'Duel started'],
  ['Sealed', (a) => `Round ${n(a.round)}: seat ${n(a.seat) + 1} sealed an encrypted move`],
  ['Stepped', (a) => `Round ${n(a.round)}: seat ${n(a.seat) + 1} stepped (encrypted)`],
  ['Scanned', (a) => `Round ${n(a.round)}: seat ${n(a.seat) + 1} scanned (encrypted)`],
  ['Picked', (a) => `Round ${n(a.round)}: seat ${n(a.seat) + 1} picked a tile`],
  ['RoundResolved', (a) => `Round ${n(a.round)}: checked on encrypted values`],
  ['RevealQueued', () => 'Decryption requested'],
  ['RoundOpened', (a) => `Round ${n(a.round)} opened`],
  ['Advanced', () => 'Deadline passed: round advanced'],
]
function n(v: unknown) {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}
const words = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()

function describe(group: RoomEvent[]): LedgerTx {
  // The game is the contract that isn't the tournament, when there is one.
  const main = group.find((e) => e.source !== 'tournament') ?? group[0]
  let what = ''
  for (const [name, say] of WHAT) {
    const ev = group.find((e) => e.name === name)
    if (ev) {
      what = say(ev.args)
      break
    }
  }
  if (!what) what = words(group[0].name)
  return { tx: group[0].tx, block: group[0].block, game: GAME[main.source], what }
}

interface LedgerState {
  roomId: bigint | null
  list: LedgerTx[]
  begin: (roomId: bigint) => void
  /** Left the room: back to games played in the browser. */
  end: () => void
  add: (groups: RoomEvent[][]) => void
}

export const useLedger = create<LedgerState>((set, get) => ({
  roomId: null,
  list: [],
  begin: (roomId) => set({ roomId, list: [] }),
  end: () => set({ roomId: null, list: [] }),
  add: (groups) => {
    const have = new Set(get().list.map((t) => t.tx))
    const fresh = groups.filter((g) => g.length && !have.has(g[0].tx)).map(describe)
    if (fresh.length) set({ list: [...get().list, ...fresh] })
  },
}))

if (import.meta.env.DEV) (window as unknown as { __ledger: typeof useLedger }).__ledger = useLedger
