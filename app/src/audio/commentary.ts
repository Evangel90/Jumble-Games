import { create } from 'zustand'
import { LINES, SPEAKERS, type Line, type LineGroup, type Who } from './lines'
import { score } from './score'

/**
 * Commentary booth: captions on screen plus the generated voice files
 * (/audio/vo/<key>.mp3, durations in manifest.json).
 *
 * Nobody gets cut off. Lines wait their turn in a queue with a short breath between
 * speakers. A line that would be stale by the time it plays is dropped instead, and
 * `filler` lines (chatter) only play when the booth is quiet.
 */

export interface Caption {
  id: number
  who: Who
  speaker: string
  text: string
}

export const useCaption = create<{ caption: Caption | null; voice: boolean }>(() => ({ caption: null, voice: true }))

let durations: Record<string, number> = {}
fetch('/audio/vo/manifest.json')
  .then((r) => (r.ok ? r.json() : {}))
  .then((m: Record<string, number>) => (durations = Array.isArray(m) ? {} : m))
  .catch(() => (durations = {}))

/** Breath between two lines. */
const GAP = 0.4
const NUMBER_WORDS = ['zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight']

interface Queued {
  key: string
  text: string
  who: Who
  seconds: number
  /** performance.now() after which it's too late to say it. */
  staleAt: number
}

let speakingUntil = 0 // performance.now() ms
const queue: Queued[] = []
let pump = 0
let seq = 0
let clearTimer = 0
let audio: HTMLAudioElement | null = null
const lastUsed = new Map<LineGroup, number>()
const cache = new Map<string, HTMLAudioElement>()

type Vars = { name?: string; id?: string; n?: number }

function render(line: Line, vars: Vars) {
  const text = line.text.replaceAll('{name}', vars.name ?? '').replaceAll('{n}', NUMBER_WORDS[vars.n ?? 0] ?? String(vars.n))
  const key =
    line.text.includes('{name}') && vars.id
      ? `${line.key}.${vars.id}`
      : line.text.includes('{n}')
        ? `${line.key}.n${vars.n}`
        : line.key
  return { text, key }
}

const voiced = (key: string) => durations[key] !== undefined && score.started && !score.isMuted && useCaption.getState().voice

function lengthOf(key: string, text: string) {
  if (voiced(key)) return durations[key] + 0.1
  return Math.max(1.8, 0.7 + text.split(/\s+/).length * 0.34) // caption-only reading time
}

/** When (ms) the booth will next be free, counting everything already queued. */
function freeAt(now: number) {
  let t = Math.max(now, speakingUntil > now ? speakingUntil + GAP * 1000 : now)
  for (const q of queue) t += (q.seconds + GAP) * 1000
  return t
}

function play(q: Queued) {
  audio?.pause()
  audio = null
  if (voiced(q.key)) {
    const a = cache.get(q.key) ?? new Audio(`/audio/vo/${q.key}.mp3`)
    cache.delete(q.key)
    a.currentTime = 0
    a.onended = () => score.duck(false)
    audio = a
    score.duck(true)
    void a.play().catch(() => score.duck(false))
  }
  speakingUntil = performance.now() + q.seconds * 1000
  const id = ++seq
  useCaption.setState({ caption: { id, who: q.who, speaker: SPEAKERS[q.who], text: q.text } })
  clearTimeout(clearTimer)
  clearTimer = window.setTimeout(() => {
    if (useCaption.getState().caption?.id === id) useCaption.setState({ caption: null })
  }, q.seconds * 1000 + 400)
}

function schedule() {
  clearTimeout(pump)
  if (!queue.length) return
  const wait = Math.max(0, speakingUntil + GAP * 1000 - performance.now())
  pump = window.setTimeout(() => {
    const now = performance.now()
    while (queue.length && queue[0].staleAt < now) queue.shift()
    const next = queue.shift()
    if (next) play(next)
    schedule()
  }, wait)
}

export interface SayOptions {
  /** Only if nobody is talking or waiting (background chatter). */
  filler?: boolean
  /** Drop the line if it can't start within this many seconds. Default 3. */
  maxWait?: number
  /** The line must have finished within this many seconds from now (picks a short enough variant). */
  deadline?: number
}

/**
 * Queues a line from `group`. Returns seconds from now until it will have finished, or 0
 * if it was dropped.
 */
export function say(group: LineGroup, vars: Vars = {}, opts: SayOptions = {}): number {
  const now = performance.now()
  if (opts.filler && (speakingUntil > now || queue.length)) return 0
  const start = freeAt(now)
  if ((start - now) / 1000 > (opts.maxWait ?? 3)) return 0

  // Pick a variant (not the same as last time), short enough for the deadline.
  const options = LINES[group] as Line[]
  const order = options.map((_, i) => i).sort(() => Math.random() - 0.5)
  const last = lastUsed.get(group)
  if (options.length > 1) order.sort((a, b) => Number(a === last) - Number(b === last))
  for (const i of order) {
    const { text, key } = render(options[i], vars)
    const seconds = lengthOf(key, text)
    const end = (start - now) / 1000 + seconds
    if (opts.deadline !== undefined && end > opts.deadline) continue
    lastUsed.set(group, i)
    queue.push({ key, text, who: options[i].who, seconds, staleAt: now + ((opts.maxWait ?? 3) + 0.5) * 1000 + (start - now) })
    schedule()
    return end
  }
  return 0
}

/** Drops everything waiting (the line being spoken finishes naturally). */
export function flush() {
  queue.length = 0
  clearTimeout(pump)
}

/** Stops the booth at once (only when the player skips ahead, e.g. "Skip intro"). */
export function hush() {
  flush()
  audio?.pause()
  audio = null
  score.duck(false)
  speakingUntil = 0
  useCaption.setState({ caption: null })
}

/** Warm the browser cache for lines likely to be needed soon. */
export function preloadVoice(keys: string[]) {
  for (const k of keys) {
    if (durations[k] === undefined || cache.has(k)) continue
    const a = new Audio(`/audio/vo/${k}.mp3`)
    a.preload = 'auto'
    cache.set(k, a)
  }
}

export function setVoice(on: boolean) {
  useCaption.setState({ voice: on })
  if (!on) {
    audio?.pause()
    score.duck(false)
  }
}

if (import.meta.env.DEV) (window as unknown as { __caption: typeof useCaption }).__caption = useCaption
