import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { drawGlyph } from '../../scene/jumbler/seats'
import { CAST } from '../trapdoor/round'
import { useDuel } from './duel'
import { CEREMONY, PODIUM_H, podiumLift } from './layout'
import { emitDrops } from './particles'

/**
 * The prize-giving: a winner's podium that rises out of the middle of the platform, and the
 * cup that comes down to the champion. The champion's own moves (walking out, taking the cup,
 * holding it to their chest) are in <Finalist/>, which tells the cup where their hands are through `cup`.
 */
export const cup = {
  /** The middle of the champion's hands, once they're reaching for it. */
  hold: new THREE.Vector3(),
  /** Where it waits for them: in front of their chest. */
  offer: new THREE.Vector3(),
  /** 0: hanging in the air; 1: in their hands. */
  held: 0,
  yaw: 0,
}

const now = () => performance.now() / 1000
const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k))
/** Seconds into the ceremony, or −1 before there's a champion. */
export const ceremonyT = (st: { champion: number | null; phaseAt: number }) => (st.champion === null ? -1 : now() - st.phaseAt)

const GOLD = '#ffc53a'
const TIER = PODIUM_H / 2
const R_LOW = 1.08
const R_TOP = 0.8

function plaque(seat: number) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 160
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#0b0d14'
  ctx.fillRect(0, 0, 512, 160)
  ctx.strokeStyle = GOLD
  ctx.lineWidth = 6
  ctx.strokeRect(6, 6, 500, 148)
  ctx.save()
  ctx.translate(34, 40)
  ctx.fillStyle = CAST[seat].color
  drawGlyph(ctx, CAST[seat].glyph, 80)
  ctx.fill()
  ctx.restore()
  ctx.fillStyle = GOLD
  ctx.font = '700 76px "Barlow Condensed", sans-serif'
  ctx.textBaseline = 'middle'
  ctx.fillText('CHAMPION', 140, 84)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** Two round tiers with lit edges; it faces +X, where the prize-giving is filmed from. */
export function Podium() {
  const root = useRef<THREE.Group>(null)
  const key = useRef<THREE.SpotLight>(null)
  const champion = useDuel((s) => s.champion)
  const color = champion !== null ? CAST[champion].color : '#ffffff'
  const tex = useMemo(() => (champion !== null ? plaque(champion) : null), [champion])
  const target = useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(0, PODIUM_H + 1.3, 0)
    return o
  }, [])
  useFrame(() => {
    const g = root.current
    if (!g) return
    const ct = ceremonyT(useDuel.getState())
    const lift = ct < 0 ? 0 : podiumLift(ct)
    g.visible = lift > 0.001
    // Its top starts flush with the deck, under the champion's feet.
    g.position.y = PODIUM_H * (lift - 1)
    if (key.current) key.current.intensity = 70 * lift
  })
  return (
    <>
      <primitive object={target} />
      {/* The champion's key light, from the camera's side. */}
      <spotLight ref={key} target={target} position={[5.5, 5.2, 2.2]} color="#fff1d8" angle={0.36} penumbra={0.7} distance={12} decay={1.1} intensity={0} />
      <group ref={root} visible={false}>
        <mesh position={[0, TIER / 2, 0]} receiveShadow>
          <cylinderGeometry args={[R_LOW, R_LOW + 0.05, TIER, 48]} />
          <meshStandardMaterial color="#141823" metalness={0.75} roughness={0.38} />
        </mesh>
        <mesh position={[0, TIER * 1.5, 0]} receiveShadow>
          <cylinderGeometry args={[R_TOP, R_TOP + 0.04, TIER, 48]} />
          <meshStandardMaterial color="#1a1f2c" metalness={0.75} roughness={0.34} />
        </mesh>
        {/* Lit edges: gold on the steps, the champion's colour round the top. */}
        {[
          [R_LOW, TIER, GOLD],
          [R_TOP, PODIUM_H, color],
          [R_LOW + 0.05, 0.03, color],
        ].map(([r, y, c], i) => (
          <mesh key={i} position={[0, y as number, 0]} rotation-x={Math.PI / 2}>
            <torusGeometry args={[r as number, 0.022, 8, 64]} />
            <meshBasicMaterial color={c as string} toneMapped={false} />
          </mesh>
        ))}
        {tex && (
          <mesh position={[R_LOW + 0.045, TIER * 0.5, 0]} rotation-y={Math.PI / 2}>
            <planeGeometry args={[0.92, 0.29]} />
            <meshBasicMaterial map={tex} toneMapped={false} />
          </mesh>
        )}
      </group>
    </>
  )
}

/** The cup: gold, two handles, on a dark base banded in the champion's colour. Origin where it's held. */
function buildCup(color: string) {
  const g = new THREE.Group()
  // Deep gold with little glow of its own, so it reads as a solid cup against a bright shirt.
  const gold = new THREE.MeshStandardMaterial({ color: '#f0a400', metalness: 0.9, roughness: 0.3, emissive: '#b86a00', emissiveIntensity: 0.22 })
  const dark = new THREE.MeshStandardMaterial({ color: '#12151d', metalness: 0.6, roughness: 0.4 })
  const band = new THREE.MeshBasicMaterial({ color, toneMapped: false })
  // Profile from the foot up: foot, stem, knot, bowl flaring to the lip.
  const pts = [
    [0.0, -0.1],
    [0.085, -0.1],
    [0.075, -0.075],
    [0.028, -0.055],
    [0.022, 0.0],
    [0.036, 0.02],
    [0.024, 0.04],
    [0.07, 0.085],
    [0.118, 0.17],
    [0.138, 0.3],
    [0.146, 0.33],
    [0.134, 0.33],
    [0.125, 0.3],
    [0.0, 0.11],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), gold)
  body.castShadow = true
  g.add(body)
  for (const k of [-1, 1]) {
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.013, 8, 24, Math.PI * 1.15), gold)
    handle.position.set(k * 0.125, 0.21, 0)
    handle.rotation.z = k > 0 ? -Math.PI * 0.575 : Math.PI * 0.425
    g.add(handle)
  }
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.105, 0.07, 32), dark)
  base.position.y = -0.135
  g.add(base)
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.1, 0.018, 32), band)
  ring.position.y = -0.13
  g.add(ring)
  g.scale.setScalar(CUP_SIZE)
  return g
}

/** Bigger than life, so it reads from the wide shots. */
const CUP_SIZE = 1.3
const _at = new THREE.Vector3()
const UPWARD = new THREE.Vector3(0, 1, 0)

export function Trophy() {
  const champion = useDuel((s) => s.champion)
  const color = champion !== null ? CAST[champion].color : '#ffffff'
  const obj = useMemo(() => buildCup(color), [color])
  const glow = useRef<THREE.PointLight>(null)
  useFrame(({ clock }, dt) => {
    const ct = ceremonyT(useDuel.getState())
    obj.visible = ct >= CEREMONY.cupFrom
    if (glow.current) glow.current.visible = obj.visible
    if (!obj.visible) return
    // Down from the roof, slowing as it arrives, turning as it comes.
    const k = Math.min(1, (ct - CEREMONY.cupFrom) / (CEREMONY.reach + 0.3 - CEREMONY.cupFrom))
    const fall = 1 - (1 - k) * (1 - k)
    _at.copy(cup.offer)
    _at.y += (1 - fall) * 5.2 + Math.sin(clock.elapsedTime * 2.2) * 0.012
    const held = ease(cup.held)
    obj.position.lerpVectors(_at, cup.hold, held)
    const spin = (1 - fall) * 9 + clock.elapsedTime * 0.5 * (1 - held)
    obj.rotation.set(0, cup.yaw * held + spin * (1 - held), 0)
    glow.current?.position.copy(obj.position).setY(obj.position.y + 0.2)
    // Fountains of sparks round the podium once it's theirs.
    if (ct > CEREMONY.lifted - 0.25 && ct < CEREMONY.lifted + 3.2 && dt < 0.1) {
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2
        _at.set(Math.cos(a) * 1.25, 0.05, Math.sin(a) * 1.25)
        emitDrops(_at, i % 2 ? GOLD : color, 1, { dir: UPWARD, spread: 0.16, speed: 6.2, size: 0.014, life: 0.85, grav: 7, gain: 3.2 })
      }
    }
  })
  return (
    <>
      <primitive object={obj} visible={false} />
      <pointLight ref={glow} color="#ffcf6a" intensity={1.1} distance={3.2} decay={2} visible={false} />
    </>
  )
}
