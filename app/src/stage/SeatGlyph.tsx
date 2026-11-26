import type { Glyph } from '../scene/jumbler/seats'

const PATHS: Record<Glyph, string> = {
  diamond: 'M12 2 22 12 12 22 2 12Z',
  triangle: 'M12 2 22 20H2Z',
  circle: 'M12 3a9 9 0 1 0 0.001 0Z',
  square: 'M4 4h16v16H4Z',
  cross: 'M9 2h6v7h7v6h-7v7H9v-7H2V9h7Z',
  star: 'M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17l-6.1 3.4 1.5-6.8L2.2 9l6.9-.7Z',
  hexagon: 'M7 3h10l5 9-5 9H7l-5-9Z',
  pentagon: 'M12 2l10 7.5-3.8 12H5.8L2 9.5Z',
}

export function SeatGlyph({ glyph, color, size = 16 }: { glyph: Glyph; color: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden style={{ flex: 'none' }}>
      <path d={PATHS[glyph]} fill={color} />
    </svg>
  )
}
