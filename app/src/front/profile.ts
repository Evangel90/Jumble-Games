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

/** Practice: play as this contestant. Call before a stage mounts. */
export function applySeat(seat: number) {
  setMe(seat)
  const isBot = Array.from({ length: 8 }, (_, s) => s !== seat)
  useRound.setState({ isBot })
  useDuel.setState({ isBot })
}
