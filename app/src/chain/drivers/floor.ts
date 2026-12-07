import type { Abi } from 'viem'
import { ME, netHooks, useRound, type NetOpen } from '../../stage/trapdoor/round'
import { trapdoorFloorAbi } from '../abi'
import { ADDR, publicClient } from '../config'
import type { RoomEvent } from '../logs'
import { onEvents, useNet } from '../net'
import { send } from '../tx'

/**
 * Game 1 online: TrapdoorFloor events → the Game 1 director. Events are queued and applied
 * only when the 3D show is ready for them (a reveal still animating holds the next round's
 * opening until its results are on screen).
 */
const NO_TILE = 255
const bits = (mask: number) => Array.from({ length: 8 }, (_, s) => !!(mask & (1 << s)))
const tilesOf = (mask: number) => Array.from({ length: 32 }, (_, t) => t).filter((t) => (mask >>> t) & 1)
const seatsOf = (mask: number) => Array.from({ length: 8 }, (_, s) => s).filter((s) => mask & (1 << s))
const num = (v: unknown) => Number(v as bigint | number)

type Item = { kind: 'open'; o: NetOpen } | { kind: 'picked'; round: number; seat: number; tile: number } | { kind: 'resolved'; round: number; tiles: number[] } | { kind: 'revealed'; round: number; data: Parameters<ReturnType<typeof useRound.getState>['netRevealed']>[0] }

/** When another human's pick was last put on screen, and how long it is given before the round moves on. */
let otherPickedAt = -1e9
const SEE_PICK_MS = 3500

let queue: Item[] = []
let pump = 0
let unsub: (() => void) | null = null

function ready(item: Item) {
  const st = useRound.getState()
  const since = performance.now() / 1000 - st.phaseAt
  switch (item.kind) {
    case 'open':
      if (st.phase === 'loading') return false
      if (st.phase === 'intro') return since >= st.phaseLength
      if (st.phase === 'results') return st.settled
      return st.phase === 'choosing' || st.round === 0
    case 'picked':
      return st.phase === 'choosing' && st.round === item.round
    case 'resolved':
      // Another player's pick often arrives in the very transaction that resolves the round (the last
      // pick does it). Hold the lights for a moment so they are seen walking out to their tile.
      return st.phase === 'choosing' && st.round === item.round && performance.now() - otherPickedAt >= SEE_PICK_MS
    case 'revealed':
      return (st.phase === 'stepping' || st.phase === 'blackout') && st.round === item.round
  }
}

function apply(item: Item) {
  const st = useRound.getState()
  switch (item.kind) {
    case 'open':
      return st.netOpen(item.o)
    case 'picked':
      if (item.seat !== ME && st.botPlan[item.seat] !== item.tile) otherPickedAt = performance.now()
      return st.netPicked(item.seat, item.tile)
    case 'resolved':
      return st.netResolved(item.tiles)
    case 'revealed':
      return st.netRevealed(item.data)
  }
}

function drain() {
  // Stale items (a round we've moved past) are dropped; otherwise wait for the show.
  while (queue.length) {
    const head = queue[0]
    const round = useRound.getState().round
    const stale = head.kind === 'open' ? round > 0 && head.o.round <= round : head.round < round
    if (stale) {
      queue.shift()
      continue
    }
    if (!ready(head)) return
    queue.shift()
    apply(head)
  }
}

function onGroups(groups: RoomEvent[][]) {
  for (const g of groups) {
    const floor = g.filter((e) => e.source === 'floor')
    if (!floor.length) continue
    const revealed = floor.find((e) => e.name === 'RoundRevealed')
    if (revealed) {
      const a = revealed.args
      const wheel = floor.find((e) => e.name === 'WheelSpun')
      const over = floor.find((e) => e.name === 'GameOver')
      const fell = num(a.fell)
      queue.push({
        kind: 'revealed',
        round: num(a.round),
        data: {
          tiles: lastTiles.slice(),
          fell: bits(fell),
          holes: tilesOf(num(a.holes)),
          rescued: wheel ? (wheel.args.winners as readonly (number | bigint)[]).map(num) : null,
          advancing: over ? seatsOf(num(over.args.advancing)) : null,
        },
      })
    }
    for (const e of floor) {
      const a = e.args
      if (e.name === 'RoundOpened') {
        queue.push({
          kind: 'open',
          o: {
            round: num(a.round),
            deadline: num(a.deadline),
            alive: bits(num(a.alive)),
            botTiles: (a.botTiles as readonly (number | bigint)[]).map((t) => (num(t) === NO_TILE ? -1 : num(t))),
            holes: tilesOf(num(a.holes)),
          },
        })
      } else if (e.name === 'Picked') {
        queue.push({ kind: 'picked', round: num(a.round), seat: num(a.seat), tile: num(a.tile) })
      } else if (e.name === 'RoundResolved') {
        lastTiles = (a.tiles as readonly (number | bigint)[]).map((t) => (num(t) === NO_TILE ? -1 : num(t)))
        queue.push({ kind: 'resolved', round: num(a.round), tiles: lastTiles.slice() })
      }
    }
  }
  drain()
}
let lastTiles: number[] = Array(8).fill(-1)

/** Catch up from the contract's current state (joining, or a reload mid-game). */
async function snapshot() {
  const id = useNet.getState().roomId!
  const g = (await publicClient.readContract({ address: ADDR.floor, abi: trapdoorFloorAbi as Abi, functionName: 'getGame', args: [id] })) as readonly unknown[]
  const [phase, round, alive, bots, , holes, , tiles] = g as [number, number, number, number, number, number, number, readonly number[]]
  const room = useNet.getState().room!
  const t = tiles.map((x) => (num(x) === NO_TILE ? -1 : num(x)))
  lastTiles = t
  if (num(phase) === 1) {
    queue.push({
      kind: 'open',
      o: {
        round: num(round),
        deadline: room.deadline,
        alive: bits(num(alive)),
        botTiles: t.map((x, s) => (num(bots) & (1 << s) ? x : -1)),
        holes: tilesOf(num(holes)),
        picked: t.map((x, s) => ({ seat: s, tile: x })).filter((p) => p.tile >= 0 && !(num(bots) & (1 << p.seat))),
        instant: true,
      },
    })
  } else if (num(phase) === 2) {
    // Mid-reveal: show the round's tiles and wait in the dark for the verdict.
    queue.push({
      kind: 'open',
      o: { round: num(round), deadline: 0, alive: bits(num(alive)), botTiles: t.map((x, s) => (num(bots) & (1 << s) ? x : -1)), holes: tilesOf(num(holes)), instant: true },
    })
    queue.push({ kind: 'resolved', round: num(round), tiles: t })
  }
}

export async function startFloorDriver() {
  stopFloorDriver()
  const room = useNet.getState().room!
  useRound.getState().goOnline(Array.from({ length: 8 }, (_, s) => !!(room.botMask & (1 << s))))
  netHooks.pick = async (tile) => {
    await send({ address: ADDR.floor, abi: trapdoorFloorAbi, functionName: 'pick', args: [useNet.getState().roomId, tile] })
  }
  await snapshot()
  unsub = onEvents(onGroups)
  pump = window.setInterval(drain, 250)
}

export function stopFloorDriver() {
  unsub?.()
  unsub = null
  clearInterval(pump)
  queue = []
  netHooks.pick = null
}

export { ME }
