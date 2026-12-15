import { create } from 'zustand'
import { CAST, setMe, useRound } from '../stage/trapdoor/round'
import { useDuel } from '../stage/duel/duel'

/**
 * Who you are on the show: the contestant you play (practice; online the room assigns the
 * seat) and the name on your tag. Remembered in this browser.
 */
const NICK_KEY = 'jumble.nick'
const SEAT_KEY = 'jumble.seat'

const read = (k: string) => {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v)
  } catch {
    /* private mode */
  }
}

export const cleanNick = (s: string) =>
  s
    .replace(/[^\p{L}\p{N} _.-]/gu, '')
    .replace(/\s+/g, ' ')
    .slice(0, 14)

export const useProfile = create<{
  nick: string
  /** Contestant you play in practice. */
  seat: number
  setNick: (n: string) => void
  setSeat: (s: number) => void
}>((set) => ({
  nick: cleanNick(read(NICK_KEY) ?? ''),
  seat: Math.min(7, Math.max(0, Number(read(SEAT_KEY) ?? 0) || 0)),
  setNick(n) {
    const nick = cleanNick(n)
    write(NICK_KEY, nick.trim())
    set({ nick })
  },
  setSeat(seat) {
    write(SEAT_KEY, String(seat))
    set({ seat })
  },
}))

/** Your tag on screen: the name you chose, or the contestant's. */
export const myTag = (seat: number) => useProfile.getState().nick.trim() || CAST[seat]?.name || 'You'

/**
 * Solo rooms on Sepolia always seat you in seat 0. To play the contestant you picked, the show
 * swaps who appears in seat 0 and in that contestant's seat (name, look, colour, voice lines).
 * Presentation only: the contracts only know seats. Rooms with other people keep the usual cast,
 * so everyone in a room sees the same contestants.
 */
const BASE = CAST.map((c) => ({ ...c }))
const CAST_KEY = (room: bigint) => `jumble.castAs.${room}`
export function castAs(character: number) {
  const k = Math.min(7, Math.max(0, character | 0))
  for (let s = 0; s < 8; s++) {
    const from = s === 0 ? k : s === k ? 0 : s
    Object.assign(CAST[s], BASE[from], { seat: s })
  }
}
/** Remember the contestant picked for a solo room (a reload keeps playing them). */
export function rememberSoloCast(room: bigint, character: number) {
  write(CAST_KEY(room), String(character))
}
/** Applies a solo room's remembered contestant; any other room gets the usual cast. */
export function applyRoomCast(room: bigint) {
  const saved = read(CAST_KEY(room))
  castAs(saved === null ? 0 : Number(saved) || 0)
}

/** Practice: play as this contestant. Call before a stage mounts. */
export function applySeat(seat: number) {
  castAs(0)
  setMe(seat)
  const isBot = Array.from({ length: 8 }, (_, s) => s !== seat)
  useRound.setState({ isBot })
  useDuel.setState({ isBot })
}
