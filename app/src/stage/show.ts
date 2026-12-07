import { create } from 'zustand'
import { CAST, ME } from './trapdoor/round'

/**
 * Which game of the tournament is on screen. Game 1 hands its four survivors to Game 2.
 * `?game=2` / `?game=3` jump straight to that game with you plus random opponents (practice).
 */
export type GameNo = 1 | 2 | 3

const query = new URLSearchParams(window.location.search)
/** `?game=2&watch`: practice Game 2 from the audience (four others play), as when you fall in Game 1. */
const watchOnly = query.has('watch')

function practiceRunners() {
  const others = CAST.map((c) => c.seat)
    .filter((s) => s !== ME)
    .sort(() => Math.random() - 0.5)
  return (watchOnly ? others.slice(0, 4) : [ME, ...others.slice(0, 3)]).sort((a, b) => a - b)
}

const want = query.get('game')
const start: GameNo = want === '3' ? 3 : want === '2' ? 2 : 1

export const useShow = create<{
  game: GameNo
  /** Seats playing Game 2. */
  runners: number[]
  /** Seats in the Game 3 final. */
  finalists: number[]
  /** Came from an earlier game (audio is already running, no "Enter" click needed). */
  carriedOver: boolean
  goGame2: (runners: number[]) => void
  goGame3: (finalists: number[]) => void
}>((set) => ({
  game: start,
  runners: start === 2 ? practiceRunners() : [],
  finalists: [],
  carriedOver: false,
  goGame2: (runners) => set({ game: 2, runners: [...runners].sort((a, b) => a - b), carriedOver: true }),
  // You first if you're in it (your side of the table faces the camera).
  goGame3: (finalists) => set({ game: 3, finalists: [...finalists].sort((a, b) => Number(b === ME) - Number(a === ME)), carriedOver: true }),
}))

if (import.meta.env.DEV) (window as unknown as { __show: typeof useShow }).__show = useShow
