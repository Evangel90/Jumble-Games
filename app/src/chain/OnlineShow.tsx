import { useEffect, useRef } from 'react'
import { useShow, type GameNo } from '../stage/show'
import { setMe } from '../stage/trapdoor/round'
import { useNet } from './net'
import { applyRoomCast } from '../front/profile'
import { startFloorDriver, stopFloorDriver } from './drivers/floor'
import { startPathDriver, stopPathDriver } from './drivers/path'
import { startDuelDriver, stopDuelDriver } from './drivers/duel'

const seatsOf = (mask: number) => Array.from({ length: 8 }, (_, s) => s).filter((s) => mask & (1 << s))

/** Online: put the room's current game on screen (first attach), then keep the right chain driver running. */
export function attachShow() {
  const { room, seat, roomId } = useNet.getState()
  if (!room) return
  // Not seated in this room: there is nobody here for this browser to play.
  if (seat < 0) return
  // A solo room plays the contestant picked for it (also after a reload); other rooms the usual cast.
  if (roomId !== null) applyRoomCast(roomId)
  setMe(seat < 0 ? 0 : seat)
  const alive = seatsOf(room.alive)
  const game = Math.min(3, Math.max(1, room.stage)) as GameNo
  useShow.setState({
    game,
    runners: game === 2 ? alive : [],
    finalists: game === 3 ? [...alive].sort((a, b) => Number(b === seat) - Number(a === seat)) : [],
    // Straight into the show, also after a refresh: sound starts on the first tap (SoundUnlock).
    carriedOver: true,
  })
}

export function ChainDriver() {
  const game = useShow((s) => s.game)
  // The game before this one on screen: the show moved on from it here, so the new game plays from its start.
  const prev = useRef<number | null>(null)
  useEffect(() => {
    const fromStart = prev.current !== null && prev.current < game
    prev.current = game
    const [start, stop] = game === 1 ? [startFloorDriver, stopFloorDriver] : game === 2 ? [startPathDriver, stopPathDriver] : [startDuelDriver, stopDuelDriver]
    start(fromStart).catch((e) => useNet.setState({ error: `Couldn't load the game from Sepolia: ${(e as Error).message}` }))
    return stop
  }, [game])
  return null
}
