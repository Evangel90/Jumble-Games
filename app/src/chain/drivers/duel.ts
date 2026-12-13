import type { Abi } from 'viem'
import { ME } from '../../stage/trapdoor/round'
import { duelHooks, useDuel, type Ending } from '../../stage/duel/duel'
import { coverDuelAbi } from '../abi'
import { ADDR, publicClient } from '../config'
import type { RoomEvent } from '../logs'
import { eventHistory, onEvents, useNet } from '../net'
import { send } from '../tx'
import { encryptU8Pair } from '../zama'
import { ShowQueue, num, seatsOf, type QueueItem } from './queue'

/**
 * Game 3 online: CoverDuel events → the Game 3 director. Nothing here is private once a round
 * resolves: both hiding places and both shots are decrypted together, publicly. Before that,
 * a finalist's own browser knows only its own move.
 */
const abi = coverDuelAbi as Abi
const D = () => useDuel.getState()
let unsub: (() => void) | null = null
let q: ShowQueue | null = null
/** The contract's finalists: seats, ascending. */
let seats: [number, number] = [0, 1]
type Kind = 'open' | 'locked' | 'resolved' | 'revealed'
const kinds = new WeakMap<QueueItem, Kind>()
/** The contract's `Ending` enum (0 = none). */
const ENDINGS: (Ending | null)[] = [null, 'knockout', 'lives', 'sudden', 'coin']
const bySeat = (v0: unknown, v1: unknown) => ({ [seats[0]]: num(v0), [seats[1]]: num(v1) })

function ready(item: QueueItem) {
  const st = D()
  const since = performance.now() / 1000 - st.phaseAt
  switch (kinds.get(item)) {
    case 'open':
      if (st.phase === 'loading') return false
      if (st.phase === 'intro') return since >= st.phaseLength
      if (st.phase === 'results') return st.settled
      return st.round === 0
    case 'locked':
    case 'resolved':
      return st.phase === 'choosing' && st.round === item.round
    case 'revealed':
      return (st.phase === 'stepping' || st.phase === 'checking') && st.round === item.round
    default:
      return true
  }
}
const push = (kind: Kind, item: QueueItem) => (kinds.set(item, kind), q!.push(item))

function onGroups(groups: RoomEvent[][]) {
  for (const g of groups) {
    const ev = g.filter((e) => e.source === 'duel')
    if (!ev.length) continue
    const revealed = ev.find((e) => e.name === 'RoundRevealed')
    if (revealed) {
      const a = revealed.args
      const champ = ev.find((e) => e.name === 'Champion')
      push('revealed', {
        round: num(a.round),
        key: `revealed:${num(a.round)}`,
        apply: () =>
          D().netRevealed({
            hide: bySeat(a.hide0, a.hide1),
            shot: bySeat(a.shot0, a.shot1),
            lives: bySeat(a.lives0, a.lives1),
            champion: champ ? num(champ.args.seat) : null,
            ending: champ ? ENDINGS[num(champ.args.ending)] : null,
          }),
      })
    }
    for (const e of ev) {
      const a = e.args
      if (e.name === 'RoundOpened') {
        push('open', {
          round: num(a.round),
          open: true,
          key: `open:${num(a.round)}`,
          apply: () => D().netOpen({ round: num(a.round), deadline: num(a.deadline), broken: bySeat(a.broken0, a.broken1), sudden: Boolean(a.sudden) }),
        })
      } else if (e.name === 'Sealed') {
        const seat = num(a.seat)
        push('locked', { round: num(a.round), key: `locked:${num(a.round)}:${seat}`, apply: () => D().netLocked(seat) })
      } else if (e.name === 'RoundResolved') {
        push('resolved', { round: num(a.round), key: `resolved:${num(a.round)}`, apply: () => D().netResolved() })
      }
    }
  }
  q!.drain()
}

/** The room's current duel. `pushState` false: only learn the finalists (the history is replayed instead). */
async function snapshot(pushState: boolean) {
  const id = useNet.getState().roomId!
  const room = useNet.getState().room!
  // (phase, round, seats, lives, broken, covers, sudden, submitted, champion); phase 1 = Playing, 2 = Revealing.
  const g = (await publicClient.readContract({ address: ADDR.duel, abi, functionName: 'getGame', args: [id] })) as readonly unknown[]
  const phase = num(g[0])
  const round = num(g[1])
  const s = (g[2] as readonly unknown[]).map(num)
  seats = s[0] === s[1] ? (seatsOf(room.alive).slice(0, 2) as [number, number]) : [s[0], s[1]]
  const lives = g[3] as readonly unknown[]
  const broken = g[4] as readonly unknown[]
  const sudden = Boolean(g[6])
  const submitted = num(g[7])
  // Finalists with you first (your row is nearest the camera).
  const fin = [...seats].sort((x, y) => Number(y === ME) - Number(x === ME)) as [number, number]
  D().goOnline(Array.from({ length: 8 }, (_, k) => !!(room.botMask & (1 << k))), fin)
  if (pushState && (phase === 1 || phase === 2)) {
    // Rejoining mid-duel.
    push('open', {
      round,
      open: true,
      key: `open:${round}`,
      apply: () =>
        D().netOpen({
          round,
          deadline: phase === 1 ? room.deadline : 0,
          broken: bySeat(broken[0], broken[1]),
          sudden,
          lives: bySeat(lives[0], lives[1]),
          instant: true,
        }),
    })
    seats.forEach((seat, k) => {
      if (submitted & (1 << k)) push('locked', { round, key: `locked:${round}:${seat}`, apply: () => D().netLocked(seat) })
    })
    if (phase === 2) push('resolved', { round, key: `resolved:${round}`, apply: () => D().netResolved() })
  }
}

const haveOpening = () => eventHistory().some((g) => g.some((e) => e.source === 'duel' && e.name === 'RoundOpened' && num(e.args.round) === 1))

/** `fromStart`: the show has just finished Game 2 here, so play the duel from round 1 (see startPathDriver). */
export async function startDuelDriver(fromStart = false) {
  stopDuelDriver()
  const id = () => useNet.getState().roomId!
  duelHooks.move = async (hide, shot) => {
    const enc = await encryptU8Pair(ADDR.duel, hide, shot)
    await send({ address: ADDR.duel, abi, functionName: 'move', args: [id(), enc.handles[0], enc.handles[1], enc.proof] })
  }
  q = new ShowQueue(() => D().round, ready)
  await snapshot(!(fromStart && haveOpening()))
  onGroups(eventHistory())
  unsub = onEvents(onGroups)
  q.start()
}

export function stopDuelDriver() {
  unsub?.()
  unsub = null
  q?.stop()
  duelHooks.move = null
}
