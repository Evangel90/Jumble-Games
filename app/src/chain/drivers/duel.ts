import type { Abi, Hex } from 'viem'
import { ME } from '../../stage/trapdoor/round'
import { duelHooks, useDuel } from '../../stage/duel/duel'
import { marblesDuelAbi } from '../abi'
import { ADDR, publicClient } from '../config'
import type { RoomEvent } from '../logs'
import { onEvents, useNet } from '../net'
import { send } from '../tx'
import { decryptMine, encryptBool, encryptU8 } from '../zama'
import { ShowQueue, num, seatsOf, type QueueItem } from './queue'

/**
 * Game 3 online: MarblesDuel events → the Game 3 director. After each verdict a finalist
 * privately decrypts their own pouch (the opponent's is 20 minus it); spectators only ever
 * learn right / wrong and the champion.
 */
const abi = marblesDuelAbi as Abi
const D = () => useDuel.getState()
let unsub: (() => void) | null = null
let q: ShowQueue | null = null
let seats: [number, number] = [0, 1]
type Kind = 'open' | 'locked' | 'resolved' | 'revealed'
const kinds = new WeakMap<QueueItem, Kind>()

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

async function myPouch(): Promise<number | null> {
  const idx = seats.indexOf(ME)
  if (idx < 0) return null
  const id = useNet.getState().roomId!
  const h = (await publicClient.readContract({ address: ADDR.duel, abi, functionName: 'pouchHandle', args: [id, idx] })) as Hex
  const r = await decryptMine([{ handle: h, contract: ADDR.duel }])
  return Number(r[h])
}

function onGroups(groups: RoomEvent[][]) {
  for (const g of groups) {
    const ev = g.filter((e) => e.source === 'duel')
    if (!ev.length) continue
    const revealed = ev.find((e) => e.name === 'RoundRevealed')
    if (revealed) {
      const a = revealed.args
      const champ = ev.find((e) => e.name === 'Champion')
      // Start decrypting your pouch now; apply when the show reaches this verdict.
      const pouch = seats.includes(ME) ? myPouch().catch((e) => (console.warn('pouch decrypt failed', e), null)) : Promise.resolve(null)
      let applied = false
      push('revealed', {
        round: num(a.round),
        apply: () => {
          if (applied) return
          applied = true
          D().netDecrypting()
          void pouch.then((p) =>
            D().netRevealed({
              right: Boolean(a.right),
              myPouch: p,
              champion: champ ? num(champ.args.seat) : null,
              emptied: champ ? Boolean(champ.args.emptiedPouch) : false,
            }),
          )
        },
      })
    }
    for (const e of ev) {
      const a = e.args
      if (e.name === 'RoundOpened') {
        push('open', {
          round: num(a.round),
          open: true,
          apply: () => D().netOpen({ round: num(a.round), hider: num(a.hiderSeat), guesser: num(a.guesserSeat), deadline: num(a.deadline) }),
        })
      } else if (e.name === 'Hidden' || e.name === 'Guessed') {
        const seat = num(a.seat)
        push('locked', { round: num(a.round), apply: () => D().netLocked(seat) })
      } else if (e.name === 'RoundResolved') {
        push('resolved', { round: num(a.round), apply: () => D().netResolved() })
      }
    }
  }
  q!.drain()
}

async function snapshot() {
  const id = useNet.getState().roomId!
  const room = useNet.getState().room!
  const g = (await publicClient.readContract({ address: ADDR.duel, abi, functionName: 'getGame', args: [id] })) as readonly unknown[]
  const phase = num(g[0])
  const round = num(g[1])
  const s = (g[2] as readonly unknown[]).map(num)
  seats = s[0] === s[1] ? (seatsOf(room.alive).slice(0, 2) as [number, number]) : [s[0], s[1]]
  const hider = num(g[3])
  const guesser = num(g[4])
  const submitted = num(g[5])
  // Finalists with you first (your side faces the camera).
  const fin = [...seats].sort((x, y) => Number(y === ME) - Number(x === ME)) as [number, number]
  D().goOnline(Array.from({ length: 8 }, (_, k) => !!(room.botMask & (1 << k))), fin)
  if (phase === 2 || phase === 3) {
    // Rejoining mid-duel: your pouch tells both counts.
    let pouch: number[] | undefined
    const mine = await myPouch().catch(() => null)
    if (mine !== null) {
      pouch = Array(8).fill(0)
      pouch[ME] = mine
      pouch[fin[1]] = 20 - mine
    }
    push('open', { round, open: true, apply: () => D().netOpen({ round, hider, guesser, deadline: phase === 2 ? room.deadline : 0, pouch, instant: true }) })
    if (submitted & 1) push('locked', { round, apply: () => D().netLocked(hider) })
    if (submitted & 2) push('locked', { round, apply: () => D().netLocked(guesser) })
    if (phase === 3) push('resolved', { round, apply: () => D().netResolved() })
  }
}

export async function startDuelDriver() {
  stopDuelDriver()
  const id = () => useNet.getState().roomId!
  duelHooks.hide = async (n) => {
    const enc = await encryptU8(ADDR.duel, n)
    await send({ address: ADDR.duel, abi, functionName: 'hide', args: [id(), enc.handle, enc.proof] })
  }
  duelHooks.guess = async (odd) => {
    const enc = await encryptBool(ADDR.duel, odd)
    await send({ address: ADDR.duel, abi, functionName: 'guess', args: [id(), enc.handle, enc.proof] })
  }
  q = new ShowQueue(() => D().round, ready)
  await snapshot()
  unsub = onEvents(onGroups)
  q.start()
}

export function stopDuelDriver() {
  unsub?.()
  unsub = null
  q?.stop()
  duelHooks.hide = null
  duelHooks.guess = null
}
