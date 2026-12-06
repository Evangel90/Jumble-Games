/** Where things stand on the final's platform (metres). Rows run along X; the rows face each other across Z. */
export const GAP = 1.5
/** Covers stand a full arm-and-blaster's length in front of the finalists. */
export const COVER_Z = 2.15
export const STAND_Z = 3.25
export const PLATFORM_R = 4.25
export const slotX = (slot: number) => (slot - 1) * GAP

/**
 * The wait while both moves are sealed. `level` climbs 0→1 through the wait; `phase` is a clock
 * that runs faster as it climbs, so everything keyed to it (the lights chasing along the covers,
 * the heartbeat in the deck, the searchlights) quickens together. Written once a frame.
 */
export const suspense = { level: 0, phase: 0 }

export const HEART = '#ff3d5a'
/** A heart centred on (x, y), about 2·size wide: one life. */
export function heartPath(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.beginPath()
  ctx.moveTo(x, y + size * 0.95)
  ctx.bezierCurveTo(x - size * 1.7, y - size * 0.1, x - size * 0.8, y - size * 1.3, x, y - size * 0.4)
  ctx.bezierCurveTo(x + size * 0.8, y - size * 1.3, x + size * 1.7, y - size * 0.1, x, y + size * 0.95)
  ctx.closePath()
}

/**
 * The prize-giving, in seconds after the champion is known. The camera is on the crowd until
 * `cut`; behind that cut the champion walks out to centre stage, then the podium lifts them,
 * the cup comes down from the roof, they take it and hold it to their chest (`lifted`: it's there).
 */
export const CEREMONY = { onStage: 1.5, cut: 2.6, risen: 4.6, cupFrom: 3.4, reach: 5.3, grab: 6.0, lifted: 6.9 }
export const PODIUM_H = 0.72
const smooth = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k))
/** How far the podium has risen, 0..1, `ct` seconds into the ceremony. */
export const podiumLift = (ct: number) => smooth((ct - CEREMONY.cut) / (CEREMONY.risen - CEREMONY.cut))
