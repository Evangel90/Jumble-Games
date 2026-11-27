import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

/**
 * The broadcast camera every game shares. Directors only say which shot they want; the rig
 * decides how the camera gets there, so all three games move the same way:
 *
 *  - One lens (38° vertical) unless a shot asks for a slight zoom.
 *  - A shot is held at least MIN_HOLD seconds before the next one is taken, so the picture
 *    never ping-pongs.
 *  - Moves between shots are critically damped (no overshoot, no lurch); `cut: true` is a
 *    clean cut instead.
 *  - No hand-held shake or wobble. Any movement inside a shot is a slow, steady dolly.
 *  - The horizon stays level (no roll).
 *  - Portrait screens pull every shot back a little, so a phone sees what a laptop sees.
 */
export const LENS = 38
/** The shot on air right now (read by the on-screen graphics). */
export const onAir = { key: '', since: 0 }
const MIN_HOLD = 1.6

export interface Shot {
  /** Same key = same shot (the target may still move, e.g. following a runner). */
  key: string
  pos: THREE.Vector3
  at: THREE.Vector3
  /** Seconds to settle on the target (smaller follows tighter). Default 0.9. */
  smooth: number
  /** Cut straight to this shot instead of moving there. */
  cut: boolean
  fov: number
  /** Take this shot even if the current one hasn't been held long enough. */
  force: boolean
  /** Portrait screens may pull this shot back (off for shots from inside a space, e.g. the crowd). */
  pull: boolean
}

/** Critically damped spring (Unity's SmoothDamp), per component. */
function damp(cur: THREE.Vector3, target: THREE.Vector3, vel: THREE.Vector3, smooth: number, dt: number) {
  const omega = 2 / Math.max(0.0001, smooth)
  const x = omega * dt
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)
  for (const c of ['x', 'y', 'z'] as const) {
    const change = cur[c] - target[c]
    const temp = (vel[c] + omega * change) * dt
    vel[c] = (vel[c] - omega * temp) * exp
    cur[c] = target[c] + (change + temp) * exp
  }
}

export function useBroadcastCamera(direct: (shot: Shot, t: number) => void) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const shot = useMemo<Shot>(
    () => ({ key: '', pos: new THREE.Vector3(), at: new THREE.Vector3(), smooth: 0.9, cut: false, fov: LENS, force: false, pull: true }),
    [],
  )
  const live = useRef({
    key: '',
    since: -99,
    pos: new THREE.Vector3(),
    at: new THREE.Vector3(),
    smooth: 0.9,
    fov: LENS,
    cam: new THREE.Vector3(),
    look: new THREE.Vector3(),
    vPos: new THREE.Vector3(),
    vLook: new THREE.Vector3(),
    started: false,
    pull: 1,
    canPull: true,
    snap: false,
  })

  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const t = clock.elapsedTime
    const L = live.current
    shot.smooth = 0.9
    shot.cut = false
    shot.fov = LENS
    shot.force = false
    shot.pull = true
    direct(shot, t)

    const fresh = shot.key !== L.key
    const held = t - L.since < MIN_HOLD
    if (!L.started || (fresh && (!held || shot.force))) {
      const cut = !L.started || shot.cut
      L.key = shot.key
      L.since = t
      onAir.key = shot.key
      onAir.since = performance.now() / 1000
      L.snap = cut
      if (cut) {
        L.cam.copy(shot.pos)
        L.look.copy(shot.at)
        L.vPos.set(0, 0, 0)
        L.vLook.set(0, 0, 0)
      }
      L.started = true
    }
    // While a new shot waits its turn, the old one keeps its last framing.
    if (shot.key === L.key) {
      L.pos.copy(shot.pos)
      L.at.copy(shot.at)
      L.smooth = shot.smooth
      L.fov = shot.fov
      L.canPull = shot.pull
    }
    damp(L.cam, L.pos, L.vPos, L.smooth, dt)
    damp(L.look, L.at, L.vLook, L.smooth * 0.85, dt)
    // Narrow (portrait) screens: same framing, from further back, so the sides aren't lost.
    const want = !L.canPull ? 1 : camera.aspect < 1.25 ? Math.min(1.55, Math.pow(1.25 / camera.aspect, 0.42)) : 1
    if (L.snap) L.pull = want
    L.snap = false
    L.pull += (want - L.pull) * (1 - Math.exp(-dt * 4))
    const k = L.pull
    camera.position.copy(L.cam).sub(L.look).multiplyScalar(k).add(L.look)
    camera.lookAt(L.look)
    if (Math.abs(camera.fov - L.fov) > 0.01) {
      camera.fov += (L.fov - camera.fov) * (1 - Math.exp(-dt * 3))
      camera.updateProjectionMatrix()
    }
  })
}

/** A slow, steady 0→1 over `seconds` (for dollies inside a shot). */
export const dolly = (elapsed: number, seconds: number) => {
  const k = Math.min(1, Math.max(0, elapsed / seconds))
  return k * k * (3 - 2 * k)
}
