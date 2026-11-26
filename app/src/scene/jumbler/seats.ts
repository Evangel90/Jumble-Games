export type Glyph =
  | 'diamond'
  | 'triangle'
  | 'circle'
  | 'square'
  | 'cross'
  | 'star'
  | 'hexagon'
  | 'pentagon'

export interface Seat {
  name: string
  color: string
  glyph: Glyph
}

/** The eight seat identities. Colour + chest glyph, never a number. */
export const SEATS: Seat[] = [
  { name: 'Sky', color: '#4FC8FF', glyph: 'diamond' },
  { name: 'Amber', color: '#FFB020', glyph: 'triangle' },
  { name: 'Lime', color: '#8EE04A', glyph: 'circle' },
  { name: 'Teal', color: '#1FD1C1', glyph: 'square' },
  { name: 'Azure', color: '#3D8BFF', glyph: 'cross' },
  { name: 'Violet', color: '#9A6BFF', glyph: 'star' },
  { name: 'Magenta', color: '#F255C8', glyph: 'hexagon' },
  { name: 'Ivory', color: '#E9E4D8', glyph: 'pentagon' },
]

/** Draws a seat glyph centred in a square canvas context. */
export function drawGlyph(ctx: CanvasRenderingContext2D, glyph: Glyph, size: number) {
  const c = size / 2
  const r = size * 0.36
  ctx.beginPath()
  const poly = (n: number, rot: number, rad = r) => {
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * Math.PI * 2
      const x = c + Math.cos(a) * rad
      const y = c + Math.sin(a) * rad
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.closePath()
  }
  switch (glyph) {
    case 'diamond':
      poly(4, -Math.PI / 2)
      break
    case 'triangle':
      poly(3, -Math.PI / 2, r * 1.1)
      break
    case 'circle':
      ctx.arc(c, c, r * 0.9, 0, Math.PI * 2)
      break
    case 'square':
      poly(4, Math.PI / 4)
      break
    case 'hexagon':
      poly(6, 0)
      break
    case 'pentagon':
      poly(5, -Math.PI / 2)
      break
    case 'cross': {
      const t = r * 0.38
      ctx.rect(c - t, c - r, t * 2, r * 2)
      ctx.rect(c - r, c - t, r * 2, t * 2)
      break
    }
    case 'star':
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i / 10) * Math.PI * 2
        const rad = i % 2 === 0 ? r * 1.1 : r * 0.45
        const x = c + Math.cos(a) * rad
        const y = c + Math.sin(a) * rad
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.closePath()
      break
  }
  ctx.fill()
}
