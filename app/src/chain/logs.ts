import { decodeEventLog, pad, toHex, type Abi, type Address, type Hex, type Log } from 'viem'
import { ADDR, publicClient } from './config'
import { hiddenPathAbi, coverDuelAbi, trapdoorFloorAbi, tournamentAbi } from './abi'

/**
 * One poller per room: every game contract's events for this room, in chain order, grouped by
 * transaction (a finalize can reveal a round, spin the wheel, end the game, start the next
 * stage and open its first round all at once). No backend: just eth_getLogs on an interval.
 */
export interface RoomEvent {
  source: 'tournament' | 'floor' | 'path' | 'duel'
  name: string
  args: Record<string, unknown>
  block: bigint
  logIndex: number
  tx: Hex
}

const SOURCES: { source: RoomEvent['source']; address: Address; abi: Abi }[] = [
  { source: 'tournament', address: ADDR.tournament, abi: tournamentAbi as Abi },
  { source: 'floor', address: ADDR.floor, abi: trapdoorFloorAbi as Abi },
  { source: 'path', address: ADDR.path, abi: hiddenPathAbi as Abi },
  { source: 'duel', address: ADDR.duel, abi: coverDuelAbi as Abi },
]

function decode(log: Log): RoomEvent | null {
  const src = SOURCES.find((s) => s.address.toLowerCase() === log.address.toLowerCase())
  if (!src) return null
  try {
    const d = decodeEventLog({ abi: src.abi, data: log.data, topics: log.topics })
    return {
      source: src.source,
      name: String(d.eventName),
      args: (d.args ?? {}) as Record<string, unknown>,
      block: log.blockNumber!,
      logIndex: log.logIndex!,
      tx: log.transactionHash!,
    }
  } catch {
    return null
  }
}

const MAX_RANGE = 2000n
/** How many of the newest blocks are read again on the next poll. */
const RESCAN = 3n

export class RoomPoller {
  private from: bigint
  /** The room's first block: never read before it. */
  private floor: bigint
  private timer = 0
  private stopped = false
  private seen = new Set<string>()
  private roomId: bigint
  private onBatch: (txGroups: RoomEvent[][]) => void
  private intervalMs: number

  constructor(roomId: bigint, fromBlock: bigint, onBatch: (txGroups: RoomEvent[][]) => void, intervalMs = 2500) {
    this.roomId = roomId
    this.from = fromBlock
    this.floor = fromBlock
    this.onBatch = onBatch
    this.intervalMs = intervalMs
  }

  start() {
    void this.tick()
    return this
  }

  stop() {
    this.stopped = true
    clearTimeout(this.timer)
  }

  private async tick() {
    if (this.stopped) return
    try {
      const head = await publicClient.getBlockNumber()
      while (this.from <= head && !this.stopped) {
        const to = this.from + MAX_RANGE - 1n < head ? this.from + MAX_RANGE - 1n : head
        const logs = (await publicClient.request({
          method: 'eth_getLogs',
          params: [
            {
              address: SOURCES.map((s) => s.address),
              fromBlock: toHex(this.from),
              toBlock: toHex(to),
              topics: [null, pad(toHex(this.roomId), { size: 32 })],
            },
          ],
        } as never)) as Log[]
        const events = logs
          .map((l) => ({ ...l, blockNumber: BigInt(l.blockNumber as unknown as string), logIndex: Number(l.logIndex) }) as Log)
          .map(decode)
          .filter((e): e is RoomEvent => !!e)
          .filter((e) => {
            const k = `${e.tx}:${e.logIndex}`
            if (this.seen.has(k)) return false
            this.seen.add(k)
            return true
          })
          .sort((a, b) => (a.block === b.block ? a.logIndex - b.logIndex : a.block < b.block ? -1 : 1))
        if (events.length) {
          const groups: RoomEvent[][] = []
          for (const e of events) {
            const g = groups[groups.length - 1]
            if (g && g[0].tx === e.tx) g.push(e)
            else groups.push([e])
          }
          this.onBatch(groups)
        }
        this.from = to + 1n
      }
      // The public RPC is several nodes behind one address, and one that is a block or two behind
      // answers with no logs rather than an error. Read the newest blocks again next time (events
      // already seen are skipped), so a reveal is never missed that way.
      if (this.from > head) this.from = head > RESCAN + this.floor ? head - RESCAN : this.floor
    } catch (e) {
      console.warn('poll failed, retrying', e)
    }
    this.timer = window.setTimeout(() => void this.tick(), this.intervalMs)
  }
}
