import { create } from 'zustand'

/**
 * One tab per game key (D20). Two tabs driving the same seat would race each other's
 * transactions and both run the reveal chores, so only one tab holds the key's lock (Web Locks:
 * released automatically when the tab closes or crashes). Another tab can take over; the tab
 * that lost it stops and says so.
 *
 *   held      this tab plays
 *   elsewhere another tab holds it (this tab hasn't started anything)
 *   taken     this tab was playing and another took over
 *   none      no key yet, or the browser has no Web Locks (then there's no lock at all)
 */
export type TabLock = 'none' | 'held' | 'elsewhere' | 'taken'

export const useTabLock = create<{ state: TabLock; key: string | null }>(() => ({ state: 'none', key: null }))

let release: (() => void) | null = null
let onTaken: (() => void) | null = null

const locks = () => (typeof navigator !== 'undefined' ? navigator.locks : undefined)
const name = (key: string) => `jumble-games-key-${key.toLowerCase()}`

/** Called when another tab takes this one's lock (stop polling, stop sending). */
export function whenTaken(fn: () => void) {
  onTaken = fn
}

function hold(lockName: string, opts: LockOptions) {
  return new Promise<boolean>((resolve) => {
    locks()!
      .request(lockName, opts, (lock) => {
        if (!lock) {
          resolve(false)
          return undefined
        }
        resolve(true)
        // Hold until released or stolen.
        return new Promise<void>((r) => (release = r))
      })
      .catch((e: unknown) => {
        // AbortError: another tab stole the lock.
        if ((e as { name?: string })?.name === 'AbortError' && useTabLock.getState().state === 'held') {
          release = null
          useTabLock.setState({ state: 'taken' })
          onTaken?.()
        }
        resolve(false)
      })
  })
}

/** Try to take the key's lock for this tab. */
export async function acquire(key: string) {
  if (!locks()) {
    useTabLock.setState({ state: 'held', key })
    return true
  }
  if (useTabLock.getState().state === 'held' && useTabLock.getState().key === key) return true
  release?.()
  release = null
  const ok = await hold(name(key), { ifAvailable: true })
  useTabLock.setState({ state: ok ? 'held' : 'elsewhere', key })
  return ok
}

/** Play in this tab: the other tab is told and stops. */
export async function takeOver() {
  const { key, state } = useTabLock.getState()
  if (!key || !locks()) return
  await hold(name(key), { steal: true })
  useTabLock.setState({ state: 'held' })
  // A tab that was stopped has stale state: start it again cleanly.
  if (state === 'taken') window.location.reload()
}
