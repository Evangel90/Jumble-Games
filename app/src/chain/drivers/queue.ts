/**
 * A driver's event queue: items wait until the 3D show is ready for them (a reveal still
 * animating holds the next round's opening), stale ones are dropped.
 */
export interface QueueItem {
  round: number
  /** An opening of `round` (stale once the show is on that round or later). */
  open?: boolean
  /** Same key, same thing: a second copy (state read at start, then its event replayed) is ignored. */
  key?: string
  apply: () => void
}

export class ShowQueue {
  private items: QueueItem[] = []
  private keys = new Set<string>()
  private timer = 0
  private currentRound: () => number
  private ready: (item: QueueItem) => boolean
  constructor(currentRound: () => number, ready: (item: QueueItem) => boolean) {
    this.currentRound = currentRound
    this.ready = ready
  }
  push(item: QueueItem) {
    if (item.key) {
      if (this.keys.has(item.key)) return
      this.keys.add(item.key)
    }
    this.items.push(item)
  }
  start() {
    this.timer = window.setInterval(() => this.drain(), 250)
  }
  stop() {
    clearInterval(this.timer)
    this.items = []
    this.keys.clear()
  }
  drain() {
    while (this.items.length) {
      const head = this.items[0]
      const round = this.currentRound()
      const stale = head.open ? round > 0 && head.round <= round : head.round < round
      if (stale) {
        this.items.shift()
        continue
      }
      if (!this.ready(head)) return
      this.items.shift()
      head.apply()
    }
  }
}

export const num = (v: unknown) => Number(v as bigint | number)
export const bits = (mask: number) => Array.from({ length: 8 }, (_, s) => !!(mask & (1 << s)))
export const seatsOf = (mask: number) => Array.from({ length: 8 }, (_, s) => s).filter((s) => mask & (1 << s))
