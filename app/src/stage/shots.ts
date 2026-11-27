import * as THREE from 'three'
import type { Shot } from './broadcast'
import { useCaption } from '../audio/commentary'

/** Max (the host) has the mic right now. */
export const hostTalking = () => useCaption.getState().caption?.who === 'lead'

/**
 * Shots every game shares: the host to camera, and a cutaway to the crowd. Keys starting with
 * `host` / `players` put the matching lower third on screen (OnAir.tsx).
 */

/** Medium close-up of the host, from slightly off his eyeline. */
export function hostShot(shot: Shot, base: [number, number, number], yaw: number, standY = 0) {
  const fx = Math.sin(yaw)
  const fz = Math.cos(yaw)
  const head = new THREE.Vector3(base[0], standY + 1.62, base[2])
  shot.key = 'host'
  // Just under his eyeline, so the face shows under a cap brim.
  shot.pos.set(head.x + fx * 2.7 - fz * 0.55, head.y - 0.16, head.z + fz * 2.7 + fx * 0.55)
  shot.at.set(head.x, head.y - 0.36, head.z)
  shot.fov = 30
  shot.cut = true
  shot.force = true
}

/** Into the stands, low and wide, so the crowd's reaction fills the frame. */
export function crowdShot(shot: Shot, angle: number, t: number) {
  const a = angle + Math.sin(t * 0.15) * 0.05
  shot.key = `crowd-${angle.toFixed(2)}`
  shot.pos.set(Math.sin(a) * 9, 1.6, Math.cos(a) * 9)
  shot.at.set(Math.sin(a) * 24, 6.2, Math.cos(a) * 24)
  shot.fov = 44
  shot.pull = false
  shot.cut = true
  shot.force = true
}

/** A slow lateral track along a line of people, left to right. */
export function lineShot(shot: Shot, from: THREE.Vector3, to: THREE.Vector3, k: number, dist = 3.4, height = 1.55) {
  const x = from.x + (to.x - from.x) * k
  const z = from.z + (to.z - from.z) * k
  shot.key = 'players'
  shot.pos.set(x - 0.8, height, z + dist)
  shot.at.set(x + 0.4, 1.2, z)
  shot.fov = 34
  shot.smooth = 0.5
  shot.cut = true
}

if (import.meta.env.DEV) (window as unknown as { __caption: typeof useCaption }).__caption = useCaption
