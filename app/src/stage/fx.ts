import { useFrame } from '@react-three/fiber'
import { ME, useRound, type Phase } from './trapdoor/round'

/**
 * Show-wide animated values, written once per frame by <FxDriver/> and read by every
 * light, shader and prop. Mutable on purpose: no React re-renders in the render loop.
 *
 * The lighting rule (docs/3D_EXPERIENCE.md): light = known, darkness = encrypted.
 */
export const fx = {
  /** 0 = blackout, 1 = full broadcast. */
  light: 1,
  /** Crowd energy 0..1 (drives bounce, arms, sound later). */
  mood: 0.4,
  /** Red pit glow 0..1. */
  pit: 0.25,
  /** Cold spotlight on your own Jumbler 0..1. */
  cold: 0,
  /** Dim blue wash so people waiting in the dark stay readable 0..1. */
  wash: 0,
  /** Short white flash on reveals, decays on its own. */
  flash: 0,
  /** performance.now() until which the LED wall shows the PIT CAM feed. */
  pitCamUntil: 0,
  /** Seconds since the current phase started. */
  t: 0,
}

const TARGET: Record<Phase, { light: number; mood: number; pit: number; cold: number; wash: number }> = {
  loading: { light: 1, mood: 0.3, pit: 0.25, cold: 0, wash: 0 },
  intro: { light: 1, mood: 0.9, pit: 0.3, cold: 0, wash: 0 },
  choosing: { light: 0.85, mood: 0.45, pit: 0.3, cold: 0, wash: 0 },
  stepping: { light: 0.12, mood: 0.2, pit: 0.2, cold: 0.6, wash: 0.8 },
  blackout: { light: 0.03, mood: 0.05, pit: 0.12, cold: 1, wash: 0.7 },
  reveal: { light: 0.08, mood: 0.3, pit: 0.25, cold: 0.5, wash: 1 },
  rescue: { light: 0.55, mood: 0.85, pit: 0.7, cold: 0, wash: 0.4 },
  results: { light: 1, mood: 1, pit: 0.35, cold: 0, wash: 0 },
}

export function flash(amount = 1) {
  fx.flash = Math.max(fx.flash, amount)
}

export function FxDriver() {
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const { phase, phaseAt, inRound } = useRound.getState()
    fx.t = performance.now() / 1000 - phaseAt
    const tg = TARGET[phase]
    // Lights cut fast and come back hard; everything else eases.
    const lightRate = tg.light < fx.light ? 2.2 : 3.5
    fx.light += (tg.light - fx.light) * (1 - Math.exp(-dt * lightRate))
    fx.mood += (tg.mood - fx.mood) * (1 - Math.exp(-dt * 1.5))
    fx.pit += (tg.pit - fx.pit) * (1 - Math.exp(-dt * 3))
    const cold = inRound[ME] ? tg.cold : 0 // no spotlight on you once you're out
    fx.cold += (cold - fx.cold) * (1 - Math.exp(-dt * 2))
    fx.wash += (tg.wash - fx.wash) * (1 - Math.exp(-dt * 2))
    fx.flash *= Math.exp(-dt * 4)
    // A slow heartbeat in the pit glow while everyone waits in the dark.
    if (phase === 'blackout') fx.pit += Math.pow(Math.max(0, Math.sin(fx.t * (2.2 + fx.t * 0.06))), 12) * 0.08
  })
  return null
}

// ---- the crowd's reactions ------------------------------------------------------------------
/**
 * The audience reacts to what just happened. A reaction is a pulse (start time + strength) that
 * the crowd shader turns into a pose with per-person delays, so it ripples through the stands
 * instead of moving in lockstep. `tense` is different: a held level (0 clears it).
 *
 *   cheer     arms up, jumping            (someone survives / advances / guesses right)
 *   gasp      hands to head or mouth      (a fall, a miss)
 *   murmur    turning to neighbours       (the buzz after a gasp)
 *   applause  clapping at chest height    (round results)
 *   wave      a wave travelling round the bowl (intro, finale)
 *   ovation   everyone up, arms high      (wheel rescue, champion)
 *   tense     still, leaning in, hands clasped (countdown, encrypted waits)
 */
export type CrowdKind = 'cheer' | 'gasp' | 'murmur' | 'applause' | 'wave' | 'ovation' | 'tense'
type Pulse = { at: number; s: number }
export const crowd: Record<Exclude<CrowdKind, 'tense'>, Pulse> & { tense: number; tenseLevel: number } = {
  cheer: { at: -99, s: 0 },
  gasp: { at: -99, s: 0 },
  murmur: { at: -99, s: 0 },
  applause: { at: -99, s: 0 },
  wave: { at: -99, s: 0 },
  ovation: { at: -99, s: 0 },
  /** Target level for `tense`, 0..1. */
  tense: 0,
  /** Eased level the shader reads. */
  tenseLevel: 0,
}
/** Seconds, on the same clock the crowd shader uses. */
export const crowdClock = () => performance.now() / 1000

/** How long each pulse holds, then fades (seconds). The wave holds for two laps of the bowl. */
export const CROWD_DUR: Record<Exclude<CrowdKind, 'tense'>, { hold: number; decay: number }> = {
  cheer: { hold: 2.4, decay: 1.2 },
  gasp: { hold: 1.1, decay: 1.0 },
  murmur: { hold: 3.2, decay: 1.6 },
  applause: { hold: 3.6, decay: 1.4 },
  wave: { hold: 9.5, decay: 0.8 },
  ovation: { hold: 5.5, decay: 2.0 },
}
const ATTACK = 0.35

export function crowdReact(kind: CrowdKind, strength = 1) {
  if (kind === 'tense') {
    crowd.tense = Math.max(0, Math.min(1, strength))
    return
  }
  const p = crowd[kind]
  const t = crowdClock()
  const since = t - p.at
  if (since < CROWD_DUR[kind].hold) {
    // Already going: keep it up (and stronger if asked), without restarting the rise.
    p.s = Math.max(p.s, strength)
    if (kind !== 'wave') p.at = t - ATTACK
  } else {
    p.at = t
    p.s = strength
  }
  // Big positive moments release the tension at once.
  if (kind === 'cheer' || kind === 'ovation' || kind === 'applause') crowd.tense = 0
}
