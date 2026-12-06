import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

/**
 * Small pooled particle systems for the final: paint drops and sparks (spheres), confetti
 * (tumbling cards) and soft puffs (smoke, paint mist, muzzle flash). Anything on the set calls
 * `emit…` at the moment something happens; <Particles/> draws them all in three draw calls.
 */
interface Part {
  on: boolean
  p: THREE.Vector3
  v: THREE.Vector3
  age: number
  life: number
  size: number
  grav: number
  drag: number
  color: THREE.Color
  /** Height it comes to rest on (−Infinity: never lands). */
  floor: number
  landed: boolean
  rot: THREE.Euler
  spin: THREE.Vector3
  /** Puffs: how much they swell over their life. */
  grow: number
  seed: number
  /** Seconds a drop stays on the deck once it lands (0: it just ends its life there). */
  stay: number
}

class Pool {
  parts: Part[]
  private next = 0
  constructor(n: number) {
    this.parts = Array.from({ length: n }, () => ({
      on: false,
      p: new THREE.Vector3(),
      v: new THREE.Vector3(),
      age: 0,
      life: 1,
      size: 0.05,
      grav: 9.8,
      drag: 0,
      color: new THREE.Color(),
      floor: -Infinity,
      landed: false,
      rot: new THREE.Euler(),
      spin: new THREE.Vector3(),
      grow: 0,
      seed: 0,
      stay: 0,
    }))
  }
  take() {
    const part = this.parts[this.next]
    this.next = (this.next + 1) % this.parts.length
    part.on = true
    part.age = 0
    part.landed = false
    part.floor = -Infinity
    part.drag = 0
    part.grav = 9.8
    part.grow = 0
    part.stay = 0
    part.seed = Math.random()
    part.spin.set(0, 0, 0)
    part.rot.set(0, 0, 0)
    return part
  }
  clear() {
    for (const part of this.parts) part.on = false
  }
}

const drops = new Pool(420)
const cards = new Pool(380)
const puffs = new Pool(28)

const R = () => Math.random()
/** The platform's deck (radius), and the arena floor below it. */
const DECK_R = 4.3
const DECK_EDGE_Y = -0.3
const ARENA_Y = -0.59
const _c = new THREE.Color()

export interface BurstOpts {
  /** Main direction (need not be normalised). */
  dir?: THREE.Vector3
  /** 0 = a tight jet along `dir`, 1 = every direction. */
  spread?: number
  speed?: number
  size?: number
  life?: number
  grav?: number
  /** Multiplies the colour (above 1 glows through the bloom). */
  gain?: number
  /** Drops that reach this height stay there as specks. */
  floor?: number
  /** Seconds a landed drop stays as a speck. */
  stay?: number
}

/** A spray of round drops: paint, or sparks with `gain` well above 1. */
export function emitDrops(at: THREE.Vector3, color: THREE.ColorRepresentation, n: number, o: BurstOpts = {}) {
  const { dir, spread = 1, speed = 2.5, size = 0.045, life = 0.9, grav = 9.8, gain = 1, floor = -Infinity, stay = 0 } = o
  for (let i = 0; i < n; i++) {
    const part = drops.take()
    part.p.copy(at)
    part.v.set(R() - 0.5, R() - 0.5, R() - 0.5).normalize()
    if (dir) part.v.multiplyScalar(spread).add(_v.copy(dir).normalize()).normalize()
    part.v.multiplyScalar(speed * (0.35 + 0.9 * R()))
    part.size = size * (0.5 + R())
    part.life = life * (0.6 + 0.8 * R())
    part.grav = grav
    part.floor = floor
    part.stay = stay
    part.color.copy(_c.set(color)).multiplyScalar(gain * (0.75 + 0.5 * R()))
  }
}
const _v = new THREE.Vector3()

/** One confetti card dropped from `at`. */
export function emitCard(at: THREE.Vector3, color: THREE.ColorRepresentation, floor: number) {
  const part = cards.take()
  part.p.copy(at)
  part.v.set((R() - 0.5) * 1.2, -0.4 - R() * 0.8, (R() - 0.5) * 1.2)
  part.size = 0.75 + 0.6 * R()
  part.life = 9 + R() * 3
  part.grav = 2.2
  part.drag = 1.6
  part.floor = floor
  part.rot.set(R() * 6.28, R() * 6.28, R() * 6.28)
  part.spin.set((R() - 0.5) * 9, (R() - 0.5) * 9, (R() - 0.5) * 5)
  part.color.set(color).multiplyScalar(0.9 + 0.5 * R())
}

/** A soft round puff: smoke (`rise` > 0, dark colour), paint mist, or a muzzle flash (short life). */
export function emitPuff(at: THREE.Vector3, color: THREE.ColorRepresentation, o: { size?: number; life?: number; grow?: number; rise?: number; drift?: number } = {}) {
  const { size = 0.4, life = 0.8, grow = 1.5, rise = 0, drift = 0.3 } = o
  const part = puffs.take()
  part.p.copy(at)
  part.v.set((R() - 0.5) * drift, rise * (0.6 + 0.8 * R()), (R() - 0.5) * drift)
  part.size = size * (0.7 + 0.6 * R())
  part.life = life * (0.8 + 0.4 * R())
  part.grow = grow
  part.grav = 0
  part.color.set(color)
}

let soft: THREE.Texture | null = null
/** A white disc that fades to nothing at the edge. */
export function softDisc() {
  if (soft) return soft
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  soft = new THREE.CanvasTexture(canvas)
  return soft
}

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _s = new THREE.Vector3()
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0)

function step(pool: Pool, dt: number) {
  for (const part of pool.parts) {
    if (!part.on) continue
    part.age += dt
    if (part.age >= part.life) {
      part.on = false
      continue
    }
    if (part.landed) continue
    part.v.y -= part.grav * dt
    if (part.drag) part.v.multiplyScalar(Math.exp(-part.drag * dt))
    part.p.addScaledVector(part.v, dt)
    part.rot.x += part.spin.x * dt
    part.rot.y += part.spin.y * dt
    part.rot.z += part.spin.z * dt
    if (part.p.y <= part.floor) {
      // Past the edge of the platform there's no deck to land on: it falls on to the arena floor.
      if (part.floor > DECK_EDGE_Y && part.p.x * part.p.x + part.p.z * part.p.z > DECK_R * DECK_R) {
        part.floor = ARENA_Y
        continue
      }
      part.p.y = part.floor
      part.landed = true
      if (part.stay) part.life = part.age + part.stay * (0.6 + 0.8 * R())
    }
  }
}

export function Particles() {
  const dropMesh = useRef<THREE.InstancedMesh>(null)
  const cardMesh = useRef<THREE.InstancedMesh>(null)
  const puffRefs = useRef<(THREE.Sprite | null)[]>([])
  const tex = useMemo(() => softDisc(), [])
  useEffect(
    () => () => {
      drops.clear()
      cards.clear()
      puffs.clear()
    },
    [],
  )
  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05)
    step(drops, dt)
    step(cards, dt)
    step(puffs, dt)
    const dm = dropMesh.current
    if (dm) {
      drops.parts.forEach((part, i) => {
        if (!part.on) return dm.setMatrixAt(i, ZERO)
        // Shrinks away at the end of its life; a landed drop is a flat speck.
        const fade = Math.min(1, (part.life - part.age) / 0.25)
        const s = part.size * fade
        _s.set(part.landed ? s * 1.5 : s, part.landed ? s * 0.1 : s, part.landed ? s * 1.5 : s)
        dm.setMatrixAt(i, _m.compose(part.p, _q.identity(), _s))
        dm.setColorAt(i, part.color)
      })
      dm.instanceMatrix.needsUpdate = true
      if (dm.instanceColor) dm.instanceColor.needsUpdate = true
    }
    const cm = cardMesh.current
    if (cm) {
      cards.parts.forEach((part, i) => {
        if (!part.on) return cm.setMatrixAt(i, ZERO)
        if (part.landed) part.rot.set(-Math.PI / 2, 0, part.rot.z)
        else part.p.x += Math.sin(clock.elapsedTime * 2.3 + part.seed * 40) * 0.35 * dt
        const fade = Math.min(1, (part.life - part.age) / 0.8)
        _s.setScalar(part.size * fade)
        cm.setMatrixAt(i, _m.compose(part.p, _q.setFromEuler(part.rot), _s))
        cm.setColorAt(i, part.color)
      })
      cm.instanceMatrix.needsUpdate = true
      if (cm.instanceColor) cm.instanceColor.needsUpdate = true
    }
    puffs.parts.forEach((part, i) => {
      const sp = puffRefs.current[i]
      if (!sp) return
      sp.visible = part.on
      if (!part.on) return
      const k = part.age / part.life
      sp.position.copy(part.p)
      sp.scale.setScalar(part.size * (1 + part.grow * k))
      sp.material.color.copy(part.color)
      sp.material.opacity = Math.min(1, k * 8) * (1 - k) * 0.85
    })
  })
  return (
    <>
      <instancedMesh ref={dropMesh} args={[undefined, undefined, drops.parts.length]} frustumCulled={false}>
        <sphereGeometry args={[1, 12, 8]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={cardMesh} args={[undefined, undefined, cards.parts.length]} frustumCulled={false}>
        <planeGeometry args={[0.075, 0.12]} />
        <meshBasicMaterial toneMapped={false} side={THREE.DoubleSide} />
      </instancedMesh>
      {puffs.parts.map((_, i) => (
        <sprite key={i} ref={(s) => void (puffRefs.current[i] = s)} visible={false}>
          <spriteMaterial map={tex} transparent depthWrite={false} toneMapped={false} />
        </sprite>
      ))}
    </>
  )
}
