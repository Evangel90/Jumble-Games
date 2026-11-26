import * as THREE from 'three'

/** What the Jumbler's screen-face shows. The director drives this from game events. */
export type Expression =
  | 'idle'
  | 'nervous'
  | 'encrypted'
  | 'falling'
  | 'safe'
  | 'eliminated'
  | 'winner'
  | 'reconnecting'

export const FACE_W = 48
export const FACE_H = 32

type Sprite = readonly string[]

const EYE = ['.####.', '######', '######', '######', '######', '######', '######', '.####.']
const EYE_BLINK = ['######', '######']
const RING = ['.###.', '#...#', '#...#', '#...#', '.###.']
const CHEV_R = ['##...', '.##..', '..##.', '...##', '..##.', '.##..', '##...']
const CHEV_L = CHEV_R.map((r) => [...r].reverse().join(''))
const ARC = ['..###..', '.#####.', '##...##', '#.....#']
const CROSS = ['##...##', '###.###', '.#####.', '..###..', '.#####.', '###.###', '##...##']
const STAR = ['...#...', '..###..', '#######', '.#####.', '..###..', '.##.##.', '##...##']
const DROP = ['.#.', '.#.', '###', '###', '.#.']

const HEX: Record<string, Sprite> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '.##', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '..#', '.#.', '.#.'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
  A: ['.#.', '#.#', '###', '#.#', '#.#'],
  B: ['##.', '#.#', '##.', '#.#', '##.'],
  C: ['###', '#..', '#..', '#..', '###'],
  D: ['##.', '#.#', '#.#', '#.#', '##.'],
  E: ['###', '#..', '##.', '#..', '###'],
  F: ['###', '#..', '##.', '#..', '#..'],
}
const HEX_KEYS = Object.keys(HEX)

const COLORS = {
  eye: '#EFFFFF',
  drop: '#5EC8FF',
  cipher: '#3CF0C0',
  win: '#FFD34D',
  dead: '#FF4058',
  signal: '#EFFFFF',
}

/** Small deterministic hash so ciphertext/static look random but stable per frame step. */
function hash(a: number, b: number, c: number) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0
  h = (h ^ (h >>> 13)) * 1274126177
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

/**
 * The pixel screen on a Jumbler's head. Draws on a 48x32 canvas that is used as a
 * nearest-filtered texture, so the face stays crisp pixel art at any distance.
 */
export class FaceScreen {
  readonly canvas: HTMLCanvasElement
  readonly texture: THREE.CanvasTexture
  private ctx: CanvasRenderingContext2D
  private tint: string
  private expression: Expression = 'idle'
  private since = 0
  private seed: number

  constructor(seatColor: string, seed: number) {
    this.canvas = document.createElement('canvas')
    this.canvas.width = FACE_W
    this.canvas.height = FACE_H
    const ctx = this.canvas.getContext('2d')
    if (!ctx) throw new Error('2d canvas unavailable')
    this.ctx = ctx
    this.ctx.imageSmoothingEnabled = false
    this.tint = seatColor
    this.seed = seed
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.magFilter = THREE.NearestFilter
    this.texture.minFilter = THREE.NearestFilter
    this.texture.generateMipmaps = false
    this.texture.colorSpace = THREE.SRGBColorSpace
  }

  set(expression: Expression, time: number) {
    if (expression !== this.expression) {
      this.expression = expression
      this.since = time
    }
  }

  draw(time: number) {
    const { ctx } = this
    const t = time + this.seed
    const local = time - this.since

    // Background: near-black glass with a faint wash of the seat colour.
    ctx.globalAlpha = 1
    ctx.fillStyle = '#040508'
    ctx.fillRect(0, 0, FACE_W, FACE_H)
    ctx.globalAlpha = 0.1
    ctx.fillStyle = this.tint
    ctx.fillRect(0, 0, FACE_W, FACE_H)
    ctx.globalAlpha = 1

    switch (this.expression) {
      case 'idle':
        this.idle(t)
        break
      case 'nervous':
        this.nervous(t)
        break
      case 'encrypted':
        this.encrypted(t)
        break
      case 'falling':
        this.falling(t)
        break
      case 'safe':
        this.safe(local)
        break
      case 'eliminated':
        this.eliminated(local, t)
        break
      case 'winner':
        this.winner(t)
        break
      case 'reconnecting':
        this.reconnecting(t)
        break
    }

    // CRT scanlines.
    ctx.fillStyle = 'rgba(0,0,0,0.28)'
    for (let y = 1; y < FACE_H; y += 2) ctx.fillRect(0, y, FACE_W, 1)

    this.texture.needsUpdate = true
  }

  private sprite(s: Sprite, x: number, y: number, color: string, alpha = 1) {
    const { ctx } = this
    ctx.globalAlpha = alpha
    ctx.fillStyle = color
    for (let r = 0; r < s.length; r++) {
      const row = s[r]
      for (let c = 0; c < row.length; c++) {
        if (row[c] === '#') ctx.fillRect(Math.round(x + c), Math.round(y + r), 1, 1)
      }
    }
    ctx.globalAlpha = 1
  }

  /** Draws a sprite pair centred on the two eye positions. */
  private eyes(left: Sprite, right: Sprite, dx: number, dy: number, color: string) {
    const lw = left[0].length
    const lh = left.length
    const rw = right[0].length
    const rh = right.length
    this.sprite(left, 16 - lw / 2 + dx, 15 - lh / 2 + dy, color)
    this.sprite(right, 32 - rw / 2 + dx, 15 - rh / 2 + dy, color)
  }

  private idle(t: number) {
    const blinkCycle = t % 3.6
    const blinking = blinkCycle > 3.45 || (t % 11 > 10.6 && blinkCycle > 3.1)
    const look = Math.round(Math.sin(t * 0.35) * 2)
    if (blinking) this.eyes(EYE_BLINK, EYE_BLINK, look, 1, COLORS.eye)
    else this.eyes(EYE, EYE, look, 0, COLORS.eye)
  }

  private nervous(t: number) {
    // Pupils dart between positions with a jittery hold.
    const step = Math.floor(t * 2.6)
    const dir = [-1, 1, 0, 1, -1, -1, 1, 0][step % 8]
    const jitter = hash(step, 7, this.seed) > 0.7 ? 1 : 0
    this.eyes(RING, RING, dir, jitter, COLORS.eye)
    this.sprite(['#'], 15 + dir + 1, 14 + jitter, COLORS.eye)
    this.sprite(['#'], 31 + dir + 1, 14 + jitter, COLORS.eye)
    // A sweat drop slides down beside the right eye.
    const drop = (t * 9) % 20
    this.sprite(DROP, 40, 4 + drop, COLORS.drop, drop > 15 ? (20 - drop) / 5 : 1)
  }

  private encrypted(t: number) {
    // Columns of hex ciphertext scrolling at different speeds.
    for (let col = 0; col < 12; col++) {
      const speed = 6 + hash(col, 1, this.seed) * 10
      const offset = t * speed
      const rowShift = Math.floor(offset / 6)
      const frac = offset % 6
      for (let row = -1; row < 6; row++) {
        const k = HEX_KEYS[Math.floor(hash(col, row - rowShift, this.seed) * 16)]
        const bright = 0.25 + hash(col, row - rowShift, 99) * 0.75
        this.sprite(HEX[k], col * 4, row * 6 + frac, COLORS.cipher, bright)
      }
    }
  }

  private falling(t: number) {
    const jx = Math.round(Math.sin(t * 40) * 1)
    const jy = Math.round(Math.cos(t * 33) * 1)
    this.eyes(CHEV_R, CHEV_L, jx, jy, COLORS.eye)
  }

  private safe(local: number) {
    const bounce = local < 1.2 ? -Math.round(Math.abs(Math.sin(local * 8)) * 2) : 0
    this.eyes(ARC, ARC, 0, bounce, COLORS.eye)
  }

  private eliminated(local: number, t: number) {
    if (local < 0.7 || hash(Math.floor(t * 12), 3, this.seed) > 0.93) {
      // Static noise burst.
      for (let i = 0; i < 380; i++) {
        const x = Math.floor(hash(i, Math.floor(t * 30), 1) * FACE_W)
        const y = Math.floor(hash(i, Math.floor(t * 30), 2) * FACE_H)
        this.sprite(['#'], x, y, '#FFFFFF', 0.35 + hash(i, 5, 5) * 0.65)
      }
      return
    }
    this.eyes(CROSS, CROSS, 0, 0, COLORS.dead)
  }

  private winner(t: number) {
    const pulse = 0.7 + Math.abs(Math.sin(t * 5)) * 0.3
    const lift = Math.round(Math.sin(t * 5) * 1)
    this.eyes(STAR, STAR, 0, lift, COLORS.win)
    // Sparkles.
    for (let i = 0; i < 6; i++) {
      const step = Math.floor(t * 4 + i * 0.37)
      const x = Math.floor(hash(i, step, 11) * FACE_W)
      const y = Math.floor(hash(i, step, 12) * FACE_H)
      this.sprite(['#'], x, y, COLORS.win, pulse * 0.8)
    }
  }

  private reconnecting(t: number) {
    const filled = Math.floor(t * 2.5) % 5
    for (let i = 0; i < 4; i++) {
      const h = 3 + i * 3
      const x = 15 + i * 5
      const on = i < filled
      this.ctx.globalAlpha = on ? 1 : 0.2
      this.ctx.fillStyle = COLORS.signal
      this.ctx.fillRect(x, 23 - h, 3, h)
    }
    this.ctx.globalAlpha = 1
    // Blinking dots underneath.
    const dots = Math.floor(t * 3) % 4
    for (let i = 0; i < dots; i++) this.sprite(['#'], 21 + i * 2, 26, COLORS.signal)
  }

  dispose() {
    this.texture.dispose()
  }
}
