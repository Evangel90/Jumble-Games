import type { Abi, Hex } from 'viem'
import { ME } from '../../stage/trapdoor/round'
import { BOTS_ONLY_S, PROWS, pathHooks, usePath } from '../../stage/path/path'
import { hiddenPathAbi } from '../abi'
import { ADDR, publicClient } from '../config'
import type { RoomEvent } from '../logs'
import { onEvents, useNet } from '../net'
import { send } from '../tx'
import { decryptMine, decryptPublic, encryptU8 } from '../zama'
import { ShowQueue, bits, num, seatsOf, type QueueItem } from './queue'

/** Game 2 online: HiddenPath events → the Game 2 director. */
const abi = hiddenPathAbi as Abi
const P = () => usePath.getState()
let unsub: (() => void) | null = null
let unsave: (() => void) | null = null
let restoreTimer = 0

/** Your private knowledge (trail, misses, scan) lives only in this browser: keep it across reloads. */
const memoKey = () => `jumble.path.${String(useNet.getState().roomId)}.${ME}`
function restoreMemo() {
  try {
    const m = JSON.parse(localStorage.getItem(memoKey()) ?? 'null') as { trail: number[]; known: [string, string][] } | null
    if (m) usePath.setState({ trail: m.trail, known: new Map(m.known) as ReturnType<typeof P>['known'] })
  } catch {
    /* nothing saved */
  }
}
function saveMemo() {
  return usePath.subscribe((s, prev) => {
    if (s.trail === prev.trail && s.known === prev.known) return
    try {
      localStorage.setItem(memoKey(), JSON.stringify({ trail: s.trail, known: [...s.known.entries()] }))
    } catch {
      /* storage blocked */
    }
  })
}
let q: ShowQueue | null = null

type Kind = 'open' | 'stepped' | 'scanned' | 'resolved' | 'revealed'
const kinds = new WeakMap<QueueItem, Kind>()

function ready(item: QueueItem) {
  const st = P()
  const since = performance.now() / 1000 - st.phaseAt
  switch (kinds.get(item)) {
    case 'open':
      if (st.phase === 'loading') return false
      if (st.phase === 'intro') return since >= st.phaseLength
      if (st.phase === 'results') return st.settled
      return st.round === 0
    case 'stepped':
      return st.phase === 'choosing' && st.round === item.round
    case 'resolved': {
      if (st.phase !== 'choosing' || st.round !== item.round) return false
      // Bots only: the chain resolved the round in the transaction that opened it. Hold the cut to
      // "encrypted" until every runner has been seen stepping out (netOpen staggers them over ~6 s).
      const humanStepping = st.runners.some((s) => !st.isBot[s] && st.row[s] < PROWS)
      return humanStepping || since >= BOTS_ONLY_S
    }
    case 'revealed':
      return (st.phase === 'stepping' || st.phase === 'checking') && st.round === item.round
    default:
      return true
  }
}

function push(kind: Kind, item: QueueItem) {
  kinds.set(item, kind)
  q!.push(item)
}

async function showPath(bands: readonly Hex[]) {
  try {
    const r = await decryptPublic([...bands])
    P().netPath(bands.map((h) => Number(r.clearValues[h as keyof typeof r.clearValues] as bigint)))
  } catch (e) {
    console.warn('path decrypt failed', e)
  }
}

/** Your hint for a round: is the path to the right of the column you stepped on? Only this browser can read it. */
async function readHint(round: number, handle: Hex) {
  try {
    const r = await decryptMine([{ handle, contract: ADDR.path }])
    P().netHint(round, Boolean(r[handle]))
  } catch (e) {
    console.warn('could not decrypt your hint', e)
  }
}

/** You were auto-stepped (missed the deadline): recover your column so the trail is right. */
async function recoverMyStep() {
  try {
    const id = useNet.getState().roomId!
    const h = (await publicClient.readContract({ address: ADDR.path, abi, functionName: 'pickHandle', args: [id, ME] })) as Hex
    const r = await decryptMine([{ handle: h, contract: ADDR.path }])
    P().setMyStep(Number(r[h]))
  } catch (e) {
    console.warn('could not decrypt your auto step', e)
  }
}

function onGroups(groups: RoomEvent[][]) {
  for (const g of groups) {
    const ev = g.filter((e) => e.source === 'path')
    if (!ev.length) continue
    const revealed = ev.find((e) => e.name === 'RoundRevealed')
    if (revealed) {
      const a = revealed.args
      const over = ev.find((e) => e.name === 'GameOver')
      const rows = (a.rows as readonly unknown[]).map(num)
      push('revealed', {
        round: num(a.round),
        apply: () => P().netRevealed({ advanced: bits(num(a.advanced)), rows, advancing: over ? seatsOf(num(over.args.advancing)) : null }),
      })
    }
    for (const e of ev) {
      const a = e.args
      if (e.name === 'RoundOpened') {
        push('open', {
          round: num(a.round),
          open: true,
          apply: () =>
            P().netOpen({ round: num(a.round), deadline: num(a.deadline), stepping: bits(num(a.stepping)), rows: (a.rows as readonly unknown[]).map(num) }),
        })
      } else if (e.name === 'Stepped') {
        const seat = num(a.seat)
        push('stepped', {
          round: num(a.round),
          apply: () => {
            P().netStepped(seat)
            // Auto-stepped at the deadline: the contract chose your column, so learn it.
            if (seat === ME && a.auto_) {
              usePath.setState({ myStep: null })
              void recoverMyStep()
            }
          },
        })
      } else if (e.name === 'Hinted') {
        // Yours alone: decrypt it now, show it when (and only if) your pillar crumbles.
        if (num(a.seat) === ME) void readHint(num(a.round), a.hint as Hex)
      } else if (e.name === 'Scanned') {
        // Public fact only (who scanned); the result is theirs alone.
        P().netScanned(num(a.seat))
      } else if (e.name === 'RoundResolved') {
        push('resolved', { round: num(a.round), apply: () => P().netResolved() })
      } else if (e.name === 'PathPublished') {
        void showPath(a.bands as readonly Hex[])
      }
    }
  }
  q!.drain()
}

async function snapshot() {
  const id = useNet.getState().roomId!
  const room = useNet.getState().room!
  const g = (await publicClient.readContract({ address: ADDR.path, abi, functionName: 'getGame', args: [id] })) as readonly unknown[]
  const phase = num(g[0])
  const round = num(g[1])
  const runners = seatsOf(num(g[2]))
  const rows = (g[8] as readonly unknown[]).map(num)
  const scanned = num(g[7])
  usePath.setState({ runners })
  const crossed = num(g[4])
  const st = Array.from({ length: 8 }, (_, s) => runners.includes(s) && rows[s] < 5 && !(crossed & (1 << s)))
  if (phase === 1) {
    push('open', { round, open: true, apply: () => (usePath.setState({ scanUsed: bits(scanned) }), P().netOpen({ round, deadline: room.deadline, stepping: st, rows, instant: true })) })
    const submitted = num(g[6])
    for (const s of seatsOf(submitted)) push('stepped', { round, apply: () => P().netStepped(s) })
  } else if (phase === 2) {
    push('open', { round, open: true, apply: () => (usePath.setState({ scanUsed: bits(scanned) }), P().netOpen({ round, deadline: 0, stepping: st, rows, instant: true })) })
    push('resolved', { round, apply: () => P().netResolved() })
  }
}

export async function startPathDriver() {
  stopPathDriver()
  const room = useNet.getState().room!
  P().goOnline(Array.from({ length: 8 }, (_, s) => !!(room.botMask & (1 << s))))
  const id = () => useNet.getState().roomId!
  pathHooks.step = async (col) => {
    const enc = await encryptU8(ADDR.path, col)
    await send({ address: ADDR.path, abi, functionName: 'step', args: [id(), enc.handle, enc.proof] })
  }
  pathHooks.scan = async (row, col) => {
    const enc = await encryptU8(ADDR.path, col)
    await send({ address: ADDR.path, abi, functionName: 'scan', args: [id(), row, enc.handle, enc.proof] })
    const h = (await publicClient.readContract({ address: ADDR.path, abi, functionName: 'scanHandle', args: [id(), ME] })) as Hex
    const r = await decryptMine([{ handle: h, contract: ADDR.path }])
    return Boolean(r[h])
  }
  q = new ShowQueue(() => P().round, ready)
  await snapshot()
  // Restore after the stage resets its state on load (setLoaded → startGame).
  // Only start saving once restored, or the reset itself would overwrite the memo.
  const restore = () => {
    if (!P().loaded || P().phase === 'loading') return void (restoreTimer = window.setTimeout(restore, 200))
    restoreMemo()
    unsave = saveMemo()
  }
  restore()
  unsub = onEvents(onGroups)
  q.start()
}

export function stopPathDriver() {
  unsub?.()
  unsub = null
  clearTimeout(restoreTimer)
  unsave?.()
  unsave = null
  q?.stop()
  pathHooks.step = null
  pathHooks.scan = null
}
