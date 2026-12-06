import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { duelFace, useFace } from '../faces'
import { applyPose, findBones, type PoseLayer } from '../../scene/characters/pose'
import { useCharacter, type ClipId } from '../../scene/characters/useCharacter'
import { drawGlyph } from '../../scene/jumbler/seats'
import { flash, fx } from '../fx'
import { CAST, ME } from '../trapdoor/round'
import { Podium, Trophy, ceremonyT, cup } from './Ceremony'
import { Platform, Towers } from './DuelDressing'
import { FIRE_AT, IMPACT_AT, RISE_AT, START_LIVES, livesShown, opponentOf, standing, useDuel, type Verdict } from './duel'
import { CEREMONY, COVER_Z, GAP, HEART, PODIUM_H, STAND_Z, heartPath, podiumLift, slotX, suspense } from './layout'
import { Particles, emitDrops, emitPuff, softDisc } from './particles'

/**
 * The final's set (D41): two rows of three barricades facing each other across the platform.
 * finalists[0] takes the +Z row (side = 1), the other the −Z row (side = −1).
 *
 * What a browser can't know, it doesn't show: an opponent's cover is encrypted until the
 * reveal, so while they choose they're a backlit figure ducking between their covers (a tease,
 * not information), and once they seal they drop out of sight. Your own finalist goes where
 * you send them.
 */
export { COVER_Z, GAP, STAND_Z, slotX }
const COVER_W = 1.2
const COVER_H = 1.25
const COVER_D = 0.2
const MUZZLE_Y = 1.4
const MUZZLE_FWD = 0.62

export const sideOf = (seat: number) => (useDuel.getState().finalists[0] === seat ? 1 : -1)
/** Faces of the finalists standing at the middle of their row, for the camera. */
export const faceAt = (s: number) => new THREE.Vector3(0, 1.58, s * STAND_Z)

const now = () => performance.now() / 1000
const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k))
/** Deterministic 0..1 from a few integers (splat placement, burst directions). */
const rnd = (a: number, b = 0, c = 0) => {
  const x = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453
  return x - Math.floor(x)
}

function canvasTex(w: number, h: number, srgb = true) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const tex = new THREE.CanvasTexture(canvas)
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return { canvas, ctx: canvas.getContext('2d')!, tex }
}

// ---- paint textures -------------------------------------------------------------------------
const SPLAT_KINDS = 4
const splatCache: THREE.Texture[] = []
const dripCache: THREE.Texture[] = []
/** A burst of paint: a body, arms thrown outwards, and flecks beyond them. White; the material tints it. */
function splatTexture(kind: number) {
  if (splatCache[kind]) return splatCache[kind]
  const { ctx, tex } = canvasTex(256, 256)
  const r = (k: number) => rnd(kind + 1, k, 7)
  ctx.fillStyle = '#fff'
  const dot = (x: number, y: number, rad: number) => {
    ctx.beginPath()
    ctx.arc(x, y, rad, 0, Math.PI * 2)
    ctx.fill()
  }
  dot(128, 128, 54)
  const arms = 9 + Math.floor(r(1) * 5)
  for (let a = 0; a < arms; a++) {
    const ang = (a / arms) * Math.PI * 2 + (r(10 + a) - 0.5) * 0.5
    const len = 22 + r(30 + a) * 48
    for (let s = 0; s <= 7; s++) {
      const d = 40 + (len * s) / 7
      dot(128 + Math.cos(ang) * d, 128 + Math.sin(ang) * d, 17 * (1 - s / 8.5) + 1.5)
    }
    // A fleck thrown clear of the arm.
    if (r(50 + a) > 0.35) {
      const d = 70 + len + r(70 + a) * 16
      dot(128 + Math.cos(ang) * Math.min(d, 120), 128 + Math.sin(ang) * Math.min(d, 120), 2.5 + r(90 + a) * 5)
    }
  }
  tex.needsUpdate = true
  return (splatCache[kind] = tex)
}
/** Runs of paint from the bottom of a splat. The plane is revealed from the top as they grow. */
function dripTexture(kind: number) {
  if (dripCache[kind]) return dripCache[kind]
  const { ctx, tex } = canvasTex(128, 256)
  const r = (k: number) => rnd(kind + 1, k, 13)
  ctx.fillStyle = '#fff'
  const n = 3 + Math.floor(r(1) * 3)
  for (let i = 0; i < n; i++) {
    const x = 18 + ((i + 0.2 + r(10 + i) * 0.6) / n) * 92
    const len = 50 + r(20 + i) * 180
    const w = 5 + r(30 + i) * 6
    ctx.beginPath()
    ctx.moveTo(x - w * 1.6, 0)
    ctx.quadraticCurveTo(x - w, 26, x - w * 0.55, 46)
    ctx.lineTo(x - w * 0.5, len)
    ctx.arc(x, len, w * 0.5, Math.PI, 0, true)
    ctx.lineTo(x + w * 0.55, 46)
    ctx.quadraticCurveTo(x + w, 26, x + w * 1.6, 0)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(x, len + w * 0.35, w * 0.82, 0, Math.PI * 2)
    ctx.fill()
  }
  tex.needsUpdate = true
  return (dripCache[kind] = tex)
}

// ---- covers -------------------------------------------------------------------------------
const SLOT_NAME = ['LEFT', 'CENTRE', 'RIGHT']

/** Painted armour plate: shared by every cover (front and back). */
let plateTex: THREE.Texture | null = null
function plateTexture() {
  if (plateTex) return plateTex
  const N = 512
  const { ctx, tex } = canvasTex(N, N)
  const g = ctx.createLinearGradient(0, 0, 0, N)
  g.addColorStop(0, '#4a5264')
  g.addColorStop(1, '#2c3240')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, N, N)
  // Brushed steel.
  for (let i = 0; i < 900; i++) {
    ctx.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${0.02 + Math.random() * 0.04})`
    ctx.lineWidth = 1
    const y = Math.random() * N
    const x = Math.random() * N
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + 30 + Math.random() * 120, y)
    ctx.stroke()
  }
  // A welded frame and two inset panels.
  ctx.strokeStyle = '#161a23'
  ctx.lineWidth = 14
  ctx.strokeRect(16, 16, N - 32, N - 32)
  ctx.lineWidth = 6
  ctx.strokeRect(46, 46, N - 92, 190)
  ctx.strokeRect(46, 258, N - 92, 120)
  ctx.strokeStyle = 'rgba(255,255,255,0.14)'
  ctx.lineWidth = 2
  ctx.strokeRect(50, 50, N - 92, 190)
  ctx.strokeRect(50, 262, N - 92, 120)
  // Hazard band along the bottom.
  ctx.save()
  ctx.beginPath()
  ctx.rect(30, 398, N - 60, 74)
  ctx.clip()
  ctx.fillStyle = '#15181f'
  ctx.fillRect(0, 380, N, 110)
  ctx.strokeStyle = '#c99a1e'
  ctx.lineWidth = 26
  for (let x = -100; x < N + 100; x += 62) {
    ctx.beginPath()
    ctx.moveTo(x, 480)
    ctx.lineTo(x + 84, 390)
    ctx.stroke()
  }
  ctx.restore()
  // Bolts.
  for (const [x, y] of [
    [34, 34],
    [N - 34, 34],
    [34, N - 34],
    [N - 34, N - 34],
    [N / 2, 30],
    [N / 2, N - 30],
    [30, 248],
    [N - 30, 248],
  ]) {
    ctx.fillStyle = '#0e1016'
    ctx.beginPath()
    ctx.arc(x + 1.5, y + 2, 9, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#7f899c'
    ctx.beginPath()
    ctx.arc(x, y, 8, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#3a4150'
    ctx.fillRect(x - 5, y - 1, 10, 2)
  }
  // Knocks and scratches from earlier duels.
  for (let i = 0; i < 70; i++) {
    ctx.strokeStyle = `rgba(210,218,232,${0.05 + Math.random() * 0.12})`
    ctx.lineWidth = 1 + Math.random()
    const x = Math.random() * N
    const y = Math.random() * N
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + (Math.random() - 0.5) * 50, y + (Math.random() - 0.5) * 30)
    ctx.stroke()
  }
  tex.needsUpdate = true
  return (plateTex = tex)
}

/** What lights up on a cover: its name, stencilled, and two edge strips. White; the material tints it. */
function signTexture(slot: number) {
  const N = 512
  const { ctx, tex } = canvasTex(N, N, false)
  const draw = () => {
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, N, N)
    ctx.fillStyle = '#fff'
    ctx.fillRect(58, 62, 8, 158)
    ctx.fillRect(N - 66, 62, 8, 158)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '700 132px "Barlow Condensed", "Arial Narrow", sans-serif'
    // Fit the longest name inside the panel.
    const w = ctx.measureText(SLOT_NAME[slot]).width
    ctx.save()
    ctx.translate(N / 2, 144)
    ctx.scale(Math.min(1, 330 / w), 1)
    ctx.fillText(SLOT_NAME[slot], 0, 0)
    ctx.restore()
    // Stencil bridges.
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 140, N, 7)
    // A row of status lamps in the lower panel.
    ctx.fillStyle = '#fff'
    for (let i = 0; i < 3; i++) ctx.fillRect(N / 2 - 78 + i * 60, 308, 36, 18)
    tex.needsUpdate = true
  }
  draw()
  // The show's font may still be on its way the first time this is drawn.
  void document.fonts?.load('700 132px "Barlow Condensed"').then(draw)
  return tex
}

let reticleTex: THREE.Texture | null = null
function reticleTexture() {
  if (reticleTex) return reticleTex
  const { ctx, tex } = canvasTex(256, 256)
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 12
  ctx.beginPath()
  ctx.arc(128, 128, 92, 0, Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.arc(128, 128, 44, 0, Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = 12
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2
    ctx.beginPath()
    ctx.moveTo(128 + Math.cos(a) * 70, 128 + Math.sin(a) * 70)
    ctx.lineTo(128 + Math.cos(a) * 124, 128 + Math.sin(a) * 124)
    ctx.stroke()
  }
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.arc(128, 128, 9, 0, Math.PI * 2)
  ctx.fill()
  tex.needsUpdate = true
  return (reticleTex = tex)
}

const MAX_SPLATS = 6
/** Shots that landed on this cover (a miss: the opponent wasn't behind it). */
function splatsOn(history: Verdict[], current: Verdict | null, landed: boolean, seat: number, opp: number, slot: number) {
  const all = current && landed ? [...history.filter((v) => v.round !== current.round), current] : history
  return all.filter((v) => v.shot[opp] === slot && !v.hit[seat]).slice(-MAX_SPLATS)
}

const _p = new THREE.Vector3()
const _d = new THREE.Vector3()

/** Can you choose this cover right now (yours to hide behind, theirs to aim at)? */
function pickable(st: ReturnType<typeof useDuel.getState>, seat: number, slot: number) {
  return st.phase === 'choosing' && st.finalists.includes(ME) && !st.locked[ME] && !st.sending && st.broken[seat] !== slot
}

function Cover({ seat, side, slot }: { seat: number; side: number; slot: number }) {
  const body = useRef<THREE.Group>(null)
  const top = useRef<THREE.MeshBasicMaterial>(null)
  const target = useRef<THREE.Mesh>(null)
  const scorch = useRef<THREE.Mesh>(null)
  const splats = useRef<(THREE.Group | null)[]>([])
  const c = useRef({ fall: 0, down: false, glow: 0.8, smokeAt: 0, hover: false })
  const seatColor = useMemo(() => new THREE.Color(CAST[seat].color), [seat])
  const oppColor = useDuel((s) => CAST[opponentOf(s, seat)].color)
  // Box faces: +x, −x, +y, −y, front (+z, towards the middle), back.
  const mats = useMemo(() => {
    const plate = plateTexture()
    const sign = signTexture(slot)
    const steel = new THREE.MeshStandardMaterial({ color: '#232834', metalness: 0.8, roughness: 0.36 })
    const face = () =>
      new THREE.MeshStandardMaterial({ map: plate, metalness: 0.6, roughness: 0.42, emissive: new THREE.Color(CAST[seat].color), emissiveMap: sign, emissiveIntensity: 1 })
    return { steel, front: face(), back: face(), edge: new THREE.MeshBasicMaterial({ color: CAST[seat].color, toneMapped: false }) }
  }, [seat, slot])
  const reticle = useMemo(() => reticleTexture(), [])
  const blot = useMemo(() => splatTexture(slot % SPLAT_KINDS), [slot])
  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const st = useDuel.getState()
    const s = c.current
    const opp = opponentOf(st, seat)
    const t = now()
    // Destroyed: its charge blows, it tips forward into no man's land and goes dark.
    const broken = st.broken[seat] === slot
    const was = s.fall
    s.fall = broken ? Math.min(1, s.fall + dt / 0.7) : 0
    if (!broken) s.down = false
    if (broken && was === 0) {
      flash(0.5)
      _p.set(slotX(slot), 0.25, side * COVER_Z)
      emitDrops(_p, '#ffb347', 34, { dir: _d.set(0, 1, -side * 0.5), spread: 0.9, speed: 4.6, size: 0.028, life: 0.8, grav: 11, gain: 5, floor: 0.01 })
      emitPuff(_p, '#fff1c8', { size: 0.9, life: 0.16, grow: 1.2 })
    }
    if (broken && !s.down && s.fall >= 0.92) {
      // It lands: dust, and a few last sparks.
      s.down = true
      s.smokeAt = t
      flash(0.25)
      _p.set(slotX(slot), 0.15, side * (COVER_Z - 0.7))
      for (let i = 0; i < 5; i++) emitPuff(_d.copy(_p).setX(_p.x + (i - 2) * 0.28), '#565c6a', { size: 0.55, life: 1.5, grow: 2.2, rise: 0.5, drift: 0.7 })
      emitDrops(_p, '#ffb347', 14, { dir: _d.set(0, 1, 0), spread: 1, speed: 2.4, size: 0.022, life: 0.6, grav: 9, gain: 4, floor: 0.01 })
    }
    // It smoulders for a while.
    if (s.down && t - s.smokeAt < 7 && Math.random() < dt * 2.2) {
      _p.set(slotX(slot) + (Math.random() - 0.5) * 0.8, 0.3, side * (COVER_Z - 0.2 - Math.random() * 0.8))
      emitPuff(_p, '#3a3f4b', { size: 0.3, life: 2.2, grow: 2.4, rise: 0.7, drift: 0.2 })
    }
    if (body.current) {
      const f = ease(s.fall)
      // A little bounce as it hits the deck.
      const bounce = s.fall > 0.92 ? Math.sin(((s.fall - 0.92) / 0.08) * Math.PI) * 0.03 : 0
      body.current.rotation.x = -side * (f * (Math.PI / 2 - 0.06) - bounce)
      body.current.position.y = -f * 0.02
    }
    const pending = st.phase === 'choosing' || st.phase === 'stepping' || st.phase === 'checking'
    const dark = st.phase === 'stepping' || st.phase === 'checking'
    // Your own choice glows in your colour; nobody else's is known.
    const mine = seat === ME && pending && st.myHide === slot
    const shown = st.phase === 'reveal' && st.verdict?.hide[seat] === slot && t - st.revealAt >= RISE_AT
    // Sealed: a light runs back and forth along each row, faster and faster. It could be any of them.
    const row = standing(st, seat)
    const lap = Math.max(1, row.length * 2 - 2)
    const at = Math.floor(suspense.phase) % lap
    const chased = dark && row[at < row.length ? at : lap - at] === slot
    // A cover you can pick lifts under the pointer.
    const hover = s.hover && pickable(st, seat, slot)
    const want = broken ? 0.02 : mine ? 2.6 + 0.5 * Math.sin(clock.elapsedTime * 5) : shown ? 2.2 : dark ? (chased ? 2.3 : 0.28) : hover ? 1.9 : 0.95
    s.glow += (want - s.glow) * (1 - Math.exp(-dt * (dark ? 22 : 9)))
    mats.front.emissiveIntensity = s.glow
    mats.back.emissiveIntensity = s.glow * 0.9
    top.current?.color.copy(seatColor).multiplyScalar(broken ? 0.04 : 0.35 + s.glow * 0.75)
    mats.edge.color.copy(seatColor).multiplyScalar(broken ? 0.03 : 0.2 + s.glow * 0.45)
    if (scorch.current) scorch.current.visible = broken
    if (target.current) {
      const aimed = opp === ME && pending && st.myShot === slot && !broken
      target.current.visible = aimed
      target.current.rotation.z = clock.elapsedTime * 0.9
      target.current.scale.setScalar(1 + 0.06 * Math.sin(clock.elapsedTime * 6))
    }
    const landed = st.phase === 'reveal' && t - st.revealAt >= IMPACT_AT
    const list = broken ? [] : splatsOn(st.history, st.verdict, landed || st.phase === 'results', seat, opp, slot)
    splats.current.forEach((g, i) => {
      if (!g) return
      const v = list[i]
      g.visible = !!v
      if (!v) return
      const age = v === st.verdict && st.phase === 'reveal' ? t - st.revealAt - IMPACT_AT : 99
      const pop = ease(age / 0.14)
      const size = (0.5 + 0.26 * rnd(v.round, slot, 1)) * (0.35 + 0.65 * pop)
      const y = 0.62 + rnd(v.round, slot, 4) * 0.42
      g.position.set((rnd(v.round, slot, 3) - 0.5) * 0.6, y, COVER_D / 2 + 0.006 + i * 0.003)
      const blob = g.children[0]
      const drip = g.children[1]
      blob.scale.set(size * (0.9 + 0.3 * rnd(v.round, slot, 2)), size, 1)
      blob.rotation.z = rnd(v.round, slot, 5) * 6.28
      // The paint runs: slowly, and never past the foot of the cover.
      const run = Math.min(y - 0.1, 0.34 + 0.3 * rnd(v.round, slot, 6)) * ease(age / 2.6)
      drip.visible = run > 0.01
      drip.scale.set(size * 0.62, Math.max(0.001, run), 1)
    })
  })
  // The front faces the middle of the platform.
  return (
    <group position={[slotX(slot), 0, side * COVER_Z]} rotation-y={side > 0 ? Math.PI : 0}>
      <group ref={body}>
        <mesh position={[0, COVER_H / 2 + 0.04, 0]} castShadow receiveShadow material={[mats.steel, mats.steel, mats.steel, mats.steel, mats.front, mats.back]}>
          <boxGeometry args={[COVER_W, COVER_H, COVER_D]} />
        </mesh>
        {/* Posts, with a light strip down the front of each. */}
        {[-1, 1].map((k) => (
          <group key={k} position={[k * (COVER_W / 2 + 0.035), 0, 0]}>
            <mesh position={[0, (COVER_H + 0.14) / 2, 0]} castShadow material={mats.steel}>
              <boxGeometry args={[0.1, COVER_H + 0.14, COVER_D + 0.1]} />
            </mesh>
            <mesh position={[0, 0.045, -0.1]} castShadow material={mats.steel}>
              <boxGeometry args={[0.18, 0.09, 0.86]} />
            </mesh>
            {/* A brace down to the foot, on the side they hide on. */}
            <mesh position={[0, 0.4, -0.3]} rotation-x={0.62} castShadow material={mats.steel}>
              <boxGeometry args={[0.06, 0.92, 0.06]} />
            </mesh>
          </group>
        ))}
        {[-1, 1].map((k) => (
          <mesh key={`e${k}`} position={[k * (COVER_W / 2 + 0.035), COVER_H / 2 + 0.07, COVER_D / 2 + 0.052]} material={mats.edge}>
            <planeGeometry args={[0.028, COVER_H - 0.16]} />
          </mesh>
        ))}
        {/* The owner's colour along the top edge. */}
        <mesh position={[0, COVER_H + 0.065, 0]}>
          <boxGeometry args={[COVER_W - 0.04, 0.05, COVER_D + 0.03]} />
          <meshBasicMaterial ref={top} color={CAST[seat].color} toneMapped={false} />
        </mesh>
        {/* Tap the set to choose: one of your own covers to hide behind it, one of theirs to aim at it. */}
        <mesh
          position={[0, COVER_H / 2 + 0.1, seat === ME ? -0.55 : 0]}
          onPointerDown={(e) => {
            const st = useDuel.getState()
            if (!pickable(st, seat, slot)) return
            e.stopPropagation()
            if (seat === ME) st.setHide(slot)
            else st.setShot(slot)
          }}
          onPointerOver={() => {
            c.current.hover = true
            if (pickable(useDuel.getState(), seat, slot)) document.body.style.cursor = 'pointer'
          }}
          onPointerOut={() => {
            c.current.hover = false
            document.body.style.cursor = ''
          }}
        >
          <boxGeometry args={[COVER_W + 0.28, COVER_H + 0.3, seat === ME ? 1.7 : 0.6]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
        {/* Your target. */}
        <mesh ref={target} position={[0, COVER_H * 0.56, COVER_D / 2 + 0.05]} visible={false}>
          <planeGeometry args={[0.78, 0.78]} />
          <meshBasicMaterial map={reticle} color={[2.4, 0.5, 0.35]} transparent depthWrite={false} toneMapped={false} />
        </mesh>
        {/* Where the charge went off (seen once it's on its face). */}
        <mesh ref={scorch} position={[0, COVER_H * 0.3, -COVER_D / 2 - 0.004]} rotation-y={Math.PI} visible={false}>
          <planeGeometry args={[1.1, 0.8]} />
          <meshBasicMaterial map={blot} color="#050608" transparent opacity={0.9} depthWrite={false} />
        </mesh>
        {Array.from({ length: MAX_SPLATS }, (_, i) => (
          <group key={i} ref={(g) => void (splats.current[i] = g)} visible={false}>
            <mesh>
              <planeGeometry args={[1, 1]} />
              <meshBasicMaterial map={splatTexture((slot + i) % SPLAT_KINDS)} color={oppColor} transparent depthWrite={false} toneMapped={false} />
            </mesh>
            <mesh geometry={DRIP_GEO}>
              <meshBasicMaterial map={dripTexture((slot + i) % SPLAT_KINDS)} color={oppColor} transparent depthWrite={false} toneMapped={false} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  )
}
/** A unit plane that hangs from its top edge, so scaling Y makes the drips longer. */
const DRIP_GEO = new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0)

// ---- LED walls ----------------------------------------------------------------------------
const wallShader = {
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 uColor;
    uniform float uLevel;
    uniform float uTime;
    uniform float uSeal;
    uniform float uPulse;
    uniform vec2 uGrid;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 g = vUv * uGrid;
      vec2 cell = floor(g);
      vec2 f = fract(g) - 0.5;
      // One square lamp per cell; far away the lamps melt into an even glow.
      float lamp = smoothstep(0.47, 0.3, max(abs(f.x), abs(f.y)));
      float far = clamp(fwidth(g.x) * 1.6, 0.0, 1.0);
      lamp = mix(lamp, 0.6, far);
      vec2 c = (cell + 0.5) / uGrid;
      // Open: tall bars drifting sideways under chevrons that climb.
      float bars = 0.5 + 0.5 * sin(c.x * 20.0 - uTime * 1.1 + sin(c.y * 2.5 + uTime * 0.5) * 1.3);
      float chev = step(0.5, fract(abs(c.x - 0.5) * 5.0 - c.y * 0.9 + uTime * 0.22));
      float open = 0.62 + 0.26 * bars + 0.12 * chev;
      // Sealed: cipher noise.
      float n = hash(cell + floor(uTime * 8.0));
      float sealed = 0.12 + 0.88 * step(0.74, n);
      float v = mix(open, sealed, uSeal);
      // A flash runs out from the middle.
      float d = abs(c.x - 0.5) * 2.0;
      v += uPulse * 2.0 * smoothstep(0.3, 0.0, abs(d - (1.0 - uPulse)));
      // Cabinet seams.
      vec2 panel = fract(vUv * vec2(uGrid.x / 16.0, uGrid.y / 16.0));
      float seam = step(panel.x, 0.012) + step(panel.y, 0.02);
      vec3 col = uColor * (uLevel * v * lamp * 1.5 + 0.015);
      gl_FragColor = vec4(col * (1.0 - 0.6 * clamp(seam, 0.0, 1.0)), 1.0);
    }`,
}

/** An LED wall behind a row. A finalist who hasn't sealed yet moves in front of it as a dark figure. */
function LedWall({ seat, side }: { seat: number; side: number }) {
  // The near wall stays low so the camera behind it sees the floor.
  const h = side > 0 ? 0.45 : 1.9
  const tall = h + 0.6
  const WIDE = 4.9
  // Built by hand: the uniforms are written every frame, so they must be this exact object.
  const wallMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        ...wallShader,
        uniforms: {
          uColor: { value: new THREE.Color(CAST[seat].color) },
          uLevel: { value: 0.5 },
          uTime: { value: 0 },
          uSeal: { value: 0 },
          uPulse: { value: 0 },
          uGrid: { value: new THREE.Vector2(80, Math.round((80 * tall) / WIDE)) },
        },
        side: THREE.DoubleSide,
      }),
    [seat, tall],
  )
  const uniforms = wallMat.uniforms
  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const st = useDuel.getState()
    let want = 0.5
    let seal = 0
    if (st.phase === 'choosing') {
      seal = st.locked[seat] ? 1 : 0
      want = st.locked[seat] ? 0.2 : 0.95
    } else if (st.phase === 'stepping' || st.phase === 'checking') {
      want = 0.12
      seal = 1
    } else if (st.phase === 'reveal') want = 0.6
    else if (st.champion !== null) want = st.champion === seat ? 1.1 : 0.2
    uniforms.uLevel.value += (want - uniforms.uLevel.value) * (1 - Math.exp(-dt * 6))
    uniforms.uSeal.value += (seal - uniforms.uSeal.value) * (1 - Math.exp(-dt * 7))
    uniforms.uPulse.value = Math.min(1, fx.flash * 1.6)
    uniforms.uTime.value = clock.elapsedTime
  })
  return (
    <group position={[0, 0, side * (STAND_Z + 0.95)]} rotation-y={side > 0 ? Math.PI : 0}>
      <mesh position={[0, h / 2 - 0.3, 0]} material={wallMat}>
        <planeGeometry args={[WIDE, tall]} />
      </mesh>
      {/* The cabinet: a rail over the top and a post at each end. */}
      <mesh position={[0, h + 0.05, -0.04]}>
        <boxGeometry args={[WIDE + 0.3, 0.1, 0.16]} />
        <meshStandardMaterial color="#1a1e29" metalness={0.8} roughness={0.35} />
      </mesh>
      {[-1, 1].map((k) => (
        <mesh key={k} position={[k * (WIDE / 2 + 0.08), h / 2 - 0.25, -0.04]}>
          <boxGeometry args={[0.14, tall + 0.1, 0.16]} />
          <meshStandardMaterial color="#1a1e29" metalness={0.8} roughness={0.35} />
        </mesh>
      ))}
    </group>
  )
}

// ---- row tag ------------------------------------------------------------------------------
function glyphTexture(seat: number) {
  const { ctx, tex } = canvasTex(128, 128)
  ctx.fillStyle = CAST[seat].color
  drawGlyph(ctx, CAST[seat].glyph, 128)
  ctx.fill()
  tex.needsUpdate = true
  return tex
}

/** Name, lives and status above a row. It hangs over the middle, so it gives no position away. */
function RowTag({ seat, side }: { seat: number; side: number }) {
  const { ctx, canvas, tex } = useMemo(() => canvasTex(512, 200), [])
  const glyph = useMemo(() => glyphTexture(seat), [seat])
  const last = useRef('')
  useFrame(() => {
    const st = useDuel.getState()
    const lives = livesShown(st, seat)
    const status =
      st.champion !== null
        ? st.champion === seat
          ? 'CHAMPION'
          : 'RUNNER-UP'
        : st.phase === 'choosing'
          ? st.locked[seat]
            ? 'SEALED'
            : 'CHOOSING'
          : st.sudden
            ? 'SUDDEN DEATH'
            : ''
    const key = `${lives}|${status}|${st.sudden}`
    if (key === last.current) return
    last.current = key
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = 'rgba(6, 8, 14, 0.8)'
    ctx.beginPath()
    ctx.roundRect(8, 8, 496, 184, 28)
    ctx.fill()
    ctx.strokeStyle = CAST[seat].color
    ctx.lineWidth = 5
    ctx.stroke()
    ctx.drawImage(glyph.image as HTMLCanvasElement, 30, 28, 72, 72)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#ffffff'
    ctx.font = '700 60px "Barlow Condensed", sans-serif'
    ctx.fillText(CAST[seat].name.toUpperCase(), 122, 62)
    // Lives: three hearts.
    for (let i = 0; i < START_LIVES; i++) {
      heartPath(ctx, 54 + i * 60, 144, 25)
      ctx.fillStyle = i < lives ? HEART : 'rgba(255,255,255,0.1)'
      ctx.fill()
      ctx.strokeStyle = i < lives ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.3)'
      ctx.lineWidth = 3
      ctx.stroke()
    }
    ctx.fillStyle = status === 'SEALED' ? '#7fdcff' : status === 'CHAMPION' ? '#8EE04A' : status === 'SUDDEN DEATH' ? '#ff6b7a' : '#aab3c5'
    ctx.font = '600 40px "Barlow Condensed", sans-serif'
    ctx.fillText(status, 232, 148)
    tex.needsUpdate = true
  })
  return (
    <sprite position={[0, 2.3, side * (STAND_Z + 0.6)]} scale={[1.5, 0.585, 1]}>
      <spriteMaterial map={tex} transparent toneMapped={false} depthWrite={false} />
    </sprite>
  )
}


// ---- the paint blaster --------------------------------------------------------------------
/** Where each finalist's blaster muzzle is right now (world space), for the paint to leave from. */
const muzzles = new Map<number, THREE.Vector3>()
/** Drawn a little over life-size, like a prop made for television. */
const BLASTER_SIZE = 1.3
/** Offset of the barrel from the palm, along the hand bone's Z (the back of the hand). */
const BLASTER_UP = 0.06

/**
 * A paint marker, built to sit in a Mixamo right hand: the hand bone's +Y runs from the wrist
 * along the fingers, so the grip lies in the palm and the barrel points where the hand points.
 * Gunmetal body, the finalist's paint in the hopper on top, at the muzzle and down each side.
 */
function buildBlaster(color: string) {
  const g = new THREE.Group()
  // Lifted a little by its own glow, so it still reads when the set goes dark.
  const body = new THREE.MeshStandardMaterial({ color: '#667089', emissive: '#232a3a', emissiveIntensity: 0.7, metalness: 0.65, roughness: 0.32 })
  const dark = new THREE.MeshStandardMaterial({ color: '#191c25', metalness: 0.5, roughness: 0.5 })
  const paint = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.2, roughness: 0.3 })
  const tank = new THREE.MeshPhysicalMaterial({ color, emissive: color, emissiveIntensity: 0.75, roughness: 0.12, clearcoat: 1, transparent: true, opacity: 0.92 })
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number, z: number, rx = 0) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(0, y, z)
    m.rotation.x = rx
    m.castShadow = true
    g.add(m)
    return m
  }
  const Z = BLASTER_UP + 0.01
  // Grip, in the palm.
  add(new THREE.BoxGeometry(0.042, 0.095, 0.058), dark, 0.075, 0)
  // Receiver, with a paint-coloured flash down each side and a sight rail on top.
  add(new THREE.BoxGeometry(0.06, 0.25, 0.082), body, 0.14, Z)
  add(new THREE.BoxGeometry(0.066, 0.15, 0.02), paint, 0.15, Z + 0.004)
  add(new THREE.BoxGeometry(0.022, 0.2, 0.014), dark, 0.15, Z + 0.048)
  // Stock, back over the wrist.
  add(new THREE.BoxGeometry(0.04, 0.13, 0.05), dark, -0.05, Z)
  add(new THREE.BoxGeometry(0.052, 0.026, 0.09), body, -0.125, Z - 0.006)
  // Barrel: shroud, tube, and a muzzle ring in the paint colour.
  add(new THREE.CylinderGeometry(0.035, 0.035, 0.13, 14), body, 0.325, Z)
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.2, 12), dark, 0.43, Z)
  add(new THREE.CylinderGeometry(0.031, 0.027, 0.04, 14), paint, 0.52, Z)
  // Air bottle under the barrel.
  add(new THREE.CylinderGeometry(0.026, 0.026, 0.15, 12), dark, 0.275, Z - 0.064)
  add(new THREE.SphereGeometry(0.026, 12, 8), paint, 0.35, Z - 0.064)
  // The hopper on top, full of their paint.
  add(new THREE.CylinderGeometry(0.017, 0.017, 0.05, 10), dark, 0.13, Z + 0.062, Math.PI / 2)
  add(new THREE.CapsuleGeometry(0.044, 0.085, 6, 14), tank, 0.12, Z + 0.118)
  const tip = new THREE.Object3D()
  tip.name = 'muzzle'
  tip.position.set(0, 0.545, Z)
  g.add(tip)
  return g
}

// ---- the finalists ------------------------------------------------------------------------
const _dir = new THREE.Vector3()
const _scale = new THREE.Vector3()
const _aim = new THREE.Vector3()
const _joint = new THREE.Vector3()
const _bend = new THREE.Vector3()
const _bx = new THREE.Vector3()
const _bz = new THREE.Vector3()
const _basis = new THREE.Matrix4()
const _want = new THREE.Quaternion()
const _parent = new THREE.Quaternion()
const UP = new THREE.Vector3(0, 1, 0)

/**
 * Turn a Mixamo limb bone so it points along `dir` (world space), by `weight`. A Mixamo bone's
 * +Y runs down the limb; its +Z is kept as close to straight up as it can be, so a blaster in
 * the hand stays the right way up whichever way they face.
 */
function pointBone(bone: THREE.Object3D | null | undefined, dir: THREE.Vector3, weight: number) {
  if (!bone?.parent || weight <= 0) return
  _bx.crossVectors(dir, UP).normalize()
  _bz.crossVectors(_bx, dir).normalize()
  _want.setFromRotationMatrix(_basis.makeBasis(_bx, dir, _bz))
  bone.parent.getWorldQuaternion(_parent)
  _want.premultiply(_parent.invert())
  bone.quaternion.slerp(_want, weight)
  bone.updateMatrixWorld(true)
}

function Finalist({ seat, side }: { seat: number; side: number }) {
  const char = useCharacter(CAST[seat].id, seat === ME ? 'idle' : 'nervous')
  const bones = useMemo(() => findBones(char.scene), [char.scene])
  const oppHead = useMemo(() => new THREE.Vector3(), [])
  useFace(char, () => duelFace(seat, oppHead.copy(faceAt(-side))))
  const root = useRef<THREE.Group>(null)
  const rim = useRef<THREE.PointLight>(null)
  // The blaster rides in their right hand for the whole duel.
  const blaster = useMemo(() => buildBlaster(CAST[seat].color), [seat])
  const hands = useMemo(() => {
    const find = (n: string) => char.scene.getObjectByName(`mixamorig${n}`) ?? char.scene.getObjectByName(`mixamorig:${n}`) ?? null
    return { right: find('RightHand'), left: find('LeftHand') }
  }, [char.scene])
  useEffect(() => {
    const hand = hands.right
    if (!hand) return
    hand.add(blaster)
    // Bones carry the rig's scale; keep the blaster life-size.
    hand.updateWorldMatrix(true, false)
    hand.getWorldScale(_scale)
    blaster.scale.setScalar(BLASTER_SIZE / (_scale.x || 1))
    const tip = blaster.getObjectByName('muzzle')!
    const at = new THREE.Vector3()
    muzzles.set(seat, at)
    blaster.userData.track = () => tip.getWorldPosition(at)
    return () => {
      hand.remove(blaster)
      muzzles.delete(seat)
    }
  }, [hands, blaster, seat])
  // Paint that found them stays on their shirt (in the jersey's own shader, so it lies on the cloth).
  const oppColor = useDuel((st) => CAST[opponentOf(st, seat)].color)
  const paint = useMemo(() => {
    let found: { color: THREE.Color; stains: { value: number } } | null = null
    char.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material
      for (const one of Array.isArray(m) ? m : m ? [m] : []) if (one.userData.paint) found = one.userData.paint
    })
    return found as { color: THREE.Color; stains: { value: number } } | null
  }, [char.scene])
  useEffect(() => {
    paint?.color.set(oppColor)
    // The cast's materials are shared with the other games: leave the shirt clean.
    return () => void (paint && (paint.stains.value = 0))
  }, [paint, oppColor])
  const c = useRef({
    x: 0,
    vel: 0,
    stagger: 0,
    crouch: 0,
    yaw: side > 0 ? Math.PI : 0,
    until: 0,
    reactKey: '',
    champKey: '',
    champAt: 0,
    teaseTo: 0,
    teaseNext: 0,
    peekUntil: 0,
    phase: '',
  })
  useFrame(({ clock }, dtRaw) => {
    const g = root.current
    if (!g) return
    const dt = Math.min(dtRaw, 0.1)
    const st = useDuel.getState()
    const s = c.current
    const t = now()
    const k = t - st.revealAt
    const opp = opponentOf(st, seat)
    // Only your own finalist's cover is known to this browser before the reveal.
    const known = seat === ME
    const home = side > 0 ? Math.PI : 0
    let targetX = 0
    let crouch = 0
    let aim = 0
    let visible = true
    let yaw = home
    let speed = 2.6
    let snap = false

    switch (st.phase) {
      case 'choosing':
        if (known) {
          targetX = st.myHide !== null ? slotX(st.myHide) : s.x
          crouch = st.myHide !== null ? 1 : 0.25
        } else if (st.locked[seat]) {
          visible = false
        } else {
          // The tease: wander between the standing covers, mostly ducked, with the odd look over the top.
          if (t > s.teaseNext) {
            const slots = standing(st, seat)
            s.teaseTo = slotX(slots[Math.floor(Math.random() * slots.length)]) + (Math.random() - 0.5) * 0.3
            s.teaseNext = t + 1.3 + Math.random() * 2.2
            s.peekUntil = Math.random() < 0.55 ? t + 1.1 + Math.random() * 0.7 : 0
          }
          targetX = s.teaseTo
          const arrived = Math.abs(targetX - s.x) < 0.08
          // Ducked, the top of their head still shows over the covers; a look over shows head and shoulders.
          crouch = arrived && t < s.peekUntil ? 0.12 : 0.62
          speed = 2.0
        }
        break
      case 'stepping':
      case 'checking':
        if (known) {
          targetX = st.myHide !== null ? slotX(st.myHide) : s.x
          crouch = 1
        } else visible = false
        break
      case 'reveal': {
        const v = st.verdict
        if (!v) break
        targetX = slotX(v.hide[seat])
        snap = s.phase !== 'reveal' && !known
        speed = 5
        const struck = v.hit[seat] && k >= IMPACT_AT
        crouch = 1 - ease((k - RISE_AT) / 0.4)
        aim = struck ? Math.max(0, 1 - (k - IMPACT_AT) / 0.25) : ease((k - RISE_AT - 0.25) / 0.45) * (1 - ease((k - FIRE_AT - 1.5) / 0.5))
        if (aim > 0.02) yaw = Math.atan2(slotX(v.shot[seat]) - s.x, -side * 2 * STAND_Z)
        // Once the paint lands: whoever is hit slumps, whoever scores celebrates.
        if (k >= IMPACT_AT + 0.15 && s.reactKey !== `${st.game}-${v.round}`) {
          s.reactKey = `${st.game}-${v.round}`
          const clip: ClipId | null = v.hit[seat] ? 'defeated' : v.hit[opp] ? 'victory' : null
          if (clip) {
            s.until = t + 3.4
            char.play(clip, { restart: true, fade: 0.2 })
          }
        }
        break
      }
      case 'results':
        // The champion takes the middle of their row for the camera.
        targetX = st.champion !== null ? 0 : s.x
        break
      default:
        targetX = 0
    }
    s.phase = st.phase

    // The prize-giving: the champion goes to centre stage (behind the cut to the crowd), is
    // lifted on the podium, then takes the cup and holds it to their chest and celebrates.
    const ct = ceremonyT(st)
    const champ = st.champion === seat
    const onStage = champ && ct >= CEREMONY.onStage
    const reach = champ ? ease((ct - CEREMONY.reach) / (CEREMONY.grab - CEREMONY.reach)) : 0
    const raise = champ ? ease((ct - CEREMONY.grab) / (CEREMONY.lifted - CEREMONY.grab)) : 0
    // Then they celebrate with it: bouncing on the spot, swaying, one fist punching the air.
    const since = ct - CEREMONY.lifted
    const party = champ ? ease(since / 0.6) : 0
    const beatAt = since * Math.PI * 1.75
    const hop = party * Math.abs(Math.sin(beatAt)) * 0.1
    if (st.champion !== null) {
      visible = true
      crouch = 0
      aim = 0
      if (s.champKey !== `${st.game}`) {
        s.champKey = `${st.game}`
        s.champAt = t
        s.until = Infinity
        char.play(champ ? 'victory' : 'defeated', { restart: true, fade: 0.3 })
      } else if (champ && s.until === Infinity && ct >= CEREMONY.reach) {
        // Out of the cheer and into taking the cup: the arms are posed from here on.
        s.until = 0
        char.play('idle', { fade: 0.45 })
      }
    } else if (s.until === Infinity) s.until = 0

    // Move along the row: ease in and out of a low run, turned towards where they're going.
    const dx = targetX - s.x
    const far = Math.abs(dx)
    const wantVel = Math.sign(dx) * Math.min(speed, far * 5)
    s.vel += (wantVel - s.vel) * (1 - Math.exp(-dt * 8))
    if (snap || far < 0.01) {
      s.x = targetX
      s.vel = 0
    } else {
      const stepX = s.vel * dt
      s.x = Math.abs(stepX) >= far ? targetX : s.x + stepX
    }
    const run = Math.min(1, Math.abs(s.vel) / 1.5)
    const moving = run > 0.25
    if (moving && aim < 0.02) {
      // Most of the way round to face the run, an eye still on the other side.
      let turn = Math.sign(s.vel) * (Math.PI / 2) - home
      while (turn > Math.PI) turn -= Math.PI * 2
      while (turn < -Math.PI) turn += Math.PI * 2
      yaw = home + turn * 0.8 * run
      // Nobody runs in a full squat.
      crouch = Math.min(crouch, 0.5)
    }
    s.crouch = st.phase === 'reveal' ? crouch : s.crouch + (crouch - s.crouch) * (1 - Math.exp(-dt * 7))
    let dy = yaw - s.yaw
    while (dy > Math.PI) dy -= Math.PI * 2
    while (dy < -Math.PI) dy += Math.PI * 2
    s.yaw += dy * (1 - Math.exp(-dt * 9))

    if (onStage) {
      s.x = 0
      s.vel = 0
      s.yaw = Math.PI / 2
    }
    if (st.champion !== null) {
      if (champ && t > s.until) char.play('idle', { fade: 0.45 })
    } else if (t > s.until) {
      const tense = st.phase === 'stepping' || st.phase === 'checking' || st.phase === 'reveal'
      if (moving) char.play('walk', { fade: 0.18, timeScale: 1.1 + 0.6 * run })
      else char.play(tense || seat !== ME ? 'nervous' : 'idle', { fade: 0.3 })
    }

    // Hit: knocked a step back before they slump.
    const v = st.verdict
    const struckNow = st.phase === 'reveal' && !!v && v.hit[seat] && k >= IMPACT_AT
    s.stagger += ((struckNow ? 1 : 0) - s.stagger) * (1 - Math.exp(-dt * (struckNow ? 14 : 2.5)))
    // The kick of the shot, gone in a quarter of a second.
    const recoil = st.phase === 'reveal' && k >= FIRE_AT && !struckNow ? Math.exp(-(k - FIRE_AT) * 9) : 0

    g.visible = visible
    if (onStage) g.position.set(0, PODIUM_H * podiumLift(ct) + hop, 0)
    else g.position.set(s.x, -0.55 * s.crouch, side * (STAND_Z + 0.3 * s.stagger))
    g.rotation.y = s.yaw
    blaster.visible = !onStage
    const reacting = t <= s.until
    const pose: PoseLayer = reacting
      ? {}
      : {
          // Knees deep, back fairly straight, head up: ready to stand, not curled into a ball.
          crouch: s.crouch * 0.55,
          tuck: s.crouch * 1.2,
          // Standing to fire they straighten right up, so the blaster clears the top of the cover.
          lean: -aim * 0.2 - recoil * 0.09 + run * 0.12,
          tilt: s.crouch > 0.5 && !moving ? Math.sin(clock.elapsedTime * 1.3 + seat) * 0.03 : 0,
          lookDown: s.crouch * 0.04,
        }
    if (party > 0) {
      pose.tilt = party * Math.sin(beatAt * 0.5) * 0.09
      pose.lean = -0.07 * party
      // Knees give as they land.
      pose.tuck = party * (1 - Math.abs(Math.sin(beatAt))) * 0.12
    }
    applyPose(g, bones, pose)

    if (champ) {
      // Body axes in the world: forward and the champion's left.
      const fwx = Math.sin(s.yaw)
      const fwz = Math.cos(s.yaw)
      // Where the cup waits: in front of their chest.
      cup.offer.set(g.position.x + fwx * 0.4, g.position.y + 1.29, g.position.z + fwz * 0.4)
      cup.yaw = s.yaw
      cup.held = ct >= CEREMONY.grab - 0.25 ? Math.min(1, (ct - (CEREMONY.grab - 0.25)) / 0.25) : 0
      if (reach > 0 && bones.RightArm && bones.LeftArm) {
        // Arms out to take it, then drawn in and held against the chest, elbows at their sides.
        const breath = Math.sin(clock.elapsedTime * 1.7) * 0.008
        const fwd = 0.4 - 0.15 * raise
        const high = 1.24 - 0.2 * raise + breath
        for (const k of [1, -1]) {
          const arm = k > 0 ? bones.LeftArm : bones.RightArm
          const fore = k > 0 ? bones.LeftForeArm : bones.RightForeArm
          const hand = k > 0 ? hands.left : hands.right
          // Each hand to its own side of the stem; celebrating, the left arm cradles it alone.
          const off = 0.085 * k * (1 - party)
          _aim.set(g.position.x + fwx * fwd + fwz * off, g.position.y + high, g.position.z + fwz * fwd - fwx * off)
          // Upper arm: at the cup while reaching, then down beside the ribs, elbow a little out.
          _dir.copy(_aim).sub(arm.getWorldPosition(_joint)).normalize()
          _bend.set(fwx * 0.12 + fwz * 0.3 * k, -0.94, fwz * 0.12 - fwx * 0.3 * k).normalize()
          _dir.lerp(_bend, raise).normalize()
          pointBone(arm, _dir, reach)
          // Forearm and hand: from the elbow to the stem.
          if (fore) {
            _dir.copy(_aim).sub(fore.getWorldPosition(_joint)).normalize()
            pointBone(fore, _dir, reach)
            pointBone(hand, _dir, reach)
          }
        }
        if (hands.left) hands.left.getWorldPosition(_aim)
        if (party > 0 && bones.RightForeArm) {
          // The right fist punches the air on every bounce.
          const punch = 0.5 + 0.5 * Math.sin(beatAt * 2 - 0.6)
          _dir.set(fwx * 0.12 - fwz * 0.34, 0.93, fwz * 0.12 + fwx * 0.34).normalize()
          pointBone(bones.RightArm, _dir, party)
          const bent = 0.75 * (1 - punch)
          _dir.set(fwx * bent - fwz * 0.08, 1, fwz * bent + fwx * 0.08).normalize()
          pointBone(bones.RightForeArm, _dir, party)
          pointBone(hands.right, _dir, party)
        }
        if (hands.left && hands.right) {
          // (_aim: the left hand, read before the right arm went up.)
          hands.right.getWorldPosition(_joint)
          cup.hold.addVectors(_aim, _joint).multiplyScalar(0.5).lerp(_aim, party)
          // The palms close round the stem, a little beyond the wrists.
          cup.hold.x += fwx * 0.07
          cup.hold.z += fwz * 0.07
          cup.hold.y += 0.07 - 0.06 * raise
        }
      } else cup.hold.copy(cup.offer)
    }
    if (!champ && !reacting && bones.RightArm && bones.LeftArm) {
      // Body axes in the world: forward and the finalist's left.
      const fx = Math.sin(s.yaw)
      const fz = Math.cos(s.yaw)
      const breath = Math.sin(clock.elapsedTime * 1.7 + seat * 1.3) * 0.025
      // Carrying: the blaster held across the body in both hands, muzzle forward, elbows in.
      const ready = 1 - ease(aim)
      if (ready > 0.01) {
        const w = ready * 0.92
        // right upper arm: down and a little forward, elbow just outside the ribs
        pointBone(bones.RightArm, _dir.set(fx * 0.38 - fz * 0.16, -0.86, fz * 0.38 + fx * 0.16).normalize(), w)
        // right forearm and hand: forward, in towards the middle, slightly up
        _dir.set(fx * 0.88 + fz * 0.34, 0.14 + breath, fz * 0.88 - fx * 0.34).normalize()
        pointBone(bones.RightForeArm, _dir, w)
        pointBone(hands.right, _dir, w)
        pointBone(bones.LeftArm, _dir.set(fx * 0.46 + fz * 0.1, -0.84, fz * 0.46 - fx * 0.1).normalize(), w)
        if (bones.LeftForeArm && hands.right) {
          // The left hand goes to the blaster's body, just ahead of the right hand.
          hands.right.getWorldPosition(_aim)
          _aim.x += fx * 0.12
          _aim.z += fz * 0.12
          _dir.copy(_aim).sub(bones.LeftForeArm.getWorldPosition(_joint)).normalize()
          pointBone(bones.LeftForeArm, _dir, w)
          pointBone(hands.left, _dir, w)
        }
      }
      // Taking aim: the right arm straightens out at the cover they chose, the left hand comes up to steady it.
      if (aim > 0.01 && v) {
        const w = ease(aim)
        _aim.set(slotX(v.shot[seat]), 1.62 + recoil * 0.9, -side * (STAND_Z - 0.2))
        _dir.copy(_aim).sub(bones.RightArm.getWorldPosition(_joint)).normalize()
        pointBone(bones.RightArm, _dir, w)
        pointBone(bones.RightForeArm, _dir, w)
        pointBone(hands.right, _dir, w)
        if (hands.right) {
          hands.right.getWorldPosition(_aim)
          _dir.copy(_aim).sub(bones.LeftArm.getWorldPosition(_joint)).normalize()
          pointBone(bones.LeftArm, _dir, w)
          pointBone(bones.LeftForeArm, _dir, w)
          pointBone(hands.left, _dir, w)
        }
      }
    }
    ;(blaster.userData.track as (() => void) | undefined)?.()
    // Every hit they've taken this duel (sudden-death hits too), the newest from the moment it lands.
    const past = st.history.filter((h) => h.hit[seat] && h !== v).length
    const hits = past + (v && v.hit[seat] && (st.phase !== 'reveal' || k >= IMPACT_AT) ? 1 : 0)
    if (paint) paint.stains.value = Math.min(4, hits)
    // Your own finalist stays lit; an unsealed opponent is only a shape against their light wall.
    if (rim.current) {
      const lit = known || st.phase === 'reveal' || st.phase === 'results' || st.phase === 'intro' || st.phase === 'loading'
      const want = lit ? 3 : 0.4
      rim.current.intensity += (want - rim.current.intensity) * (1 - Math.exp(-dt * 6))
    }
  })
  return (
    <group ref={root} position={[0, 0, side * STAND_Z]} rotation-y={side > 0 ? Math.PI : 0}>
      <primitive object={char.scene} />
      {/* Rim light in their colour, from behind. */}
      <pointLight ref={rim} position={[0, 2.4, -0.9]} color={CAST[seat].color} intensity={3} distance={4} decay={2} />
    </group>
  )
}

// ---- paint --------------------------------------------------------------------------------
const _from = new THREE.Vector3()
const _to = new THREE.Vector3()
/** A teardrop that trails behind the ball, fat end at the ball. */
const TRAIL_GEO = new THREE.CylinderGeometry(0.06, 0, 0.95, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.47)

/** One finalist's shot: a streak of paint across the platform, then the splash where it lands. */
function Paint({ seat, side }: { seat: number; side: number }) {
  const shot = useRef<THREE.Group>(null)
  const s = useRef({ fired: '', landed: '' })
  const fromAt = useRef(new THREE.Vector3())
  const color = CAST[seat].color
  const glow = useMemo(() => softDisc(), [])
  useFrame(() => {
    const st = useDuel.getState()
    const v = st.verdict
    const k = now() - st.revealAt
    if (shot.current) shot.current.visible = false
    if (st.phase !== 'reveal' || !v) return
    const opp = opponentOf(st, seat)
    const hit = v.hit[opp]
    // From the blaster in their hand (a fixed point in front of them if the rig has no hand bone).
    const muzzle = muzzles.get(seat)
    if (muzzle && k < FIRE_AT + 0.05) fromAt.current.copy(muzzle)
    else if (!muzzle) fromAt.current.set(slotX(v.hide[seat]), MUZZLE_Y, side * (STAND_Z - MUZZLE_FWD))
    _from.copy(fromAt.current)
    // A hit lands on the opponent standing behind that cover; a miss on the cover's face.
    if (hit) _to.set(slotX(v.shot[seat]), 1.42, -side * (STAND_Z - 0.14))
    else _to.set(slotX(v.shot[seat]), 0.95, -side * (COVER_Z - COVER_D / 2 - 0.02))
    const key = `${st.game}-${v.round}`
    const u = (k - FIRE_AT) / (IMPACT_AT - FIRE_AT)
    if (k >= FIRE_AT && k < FIRE_AT + 0.5 && s.current.fired !== key) {
      s.current.fired = key
      flash(0.45)
      // The blaster spits: a flash at the muzzle and a spray down the line of the shot.
      _dir.copy(_to).sub(_from).normalize()
      emitPuff(_from, '#ffffff', { size: 0.3, life: 0.08, grow: 0.6, drift: 0 })
      emitPuff(_from, color, { size: 0.34, life: 0.25, grow: 1.2, drift: 0.2 })
      emitDrops(_from, color, 12, { dir: _dir, spread: 0.3, speed: 5.5, size: 0.028, life: 0.4, gain: 1.6, floor: 0.01, stay: 4 })
    }
    if (shot.current && u >= 0 && u < 1) {
      shot.current.visible = true
      shot.current.position.lerpVectors(_from, _to, u)
      shot.current.position.y += Math.sin(u * Math.PI) * 0.12
      shot.current.lookAt(_to)
      // It sheds as it flies.
      emitDrops(shot.current.position, color, 1, { speed: 0.5, size: 0.022, life: 0.6, gain: 1.2, floor: 0.01, stay: 5 })
    }
    if (k >= IMPACT_AT && k < IMPACT_AT + 0.5 && s.current.landed !== key) {
      s.current.landed = key
      // It bursts back towards whoever fired it; the specks that reach the deck stay there.
      _dir.set(0, 0.5, side)
      emitDrops(_to, color, hit ? 48 : 34, { dir: _dir, spread: 0.85, speed: hit ? 3.6 : 2.9, size: 0.034, life: 1.2, gain: 1.3, floor: 0.01, stay: 7 })
      emitPuff(_to, '#ffffff', { size: 0.34, life: 0.09, grow: 0.8, drift: 0 })
      emitPuff(_to, color, { size: hit ? 0.6 : 0.45, life: 0.45, grow: 1.1, drift: 0.3 })
    }
  })
  return (
    <group ref={shot} visible={false}>
      <mesh scale={[0.075, 0.075, 0.16]}>
        <sphereGeometry args={[1, 14, 10]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
      <mesh geometry={TRAIL_GEO}>
        <meshBasicMaterial color={color} transparent opacity={0.55} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      <sprite scale={[0.6, 0.6, 1]}>
        <spriteMaterial map={glow} color={color} transparent opacity={0.7} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </sprite>
    </group>
  )
}

// ---- lights -------------------------------------------------------------------------------
function RowSpot({ seat, side }: { seat: number; side: number }) {
  const light = useRef<THREE.SpotLight>(null)
  const target = useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(0, 1, side * STAND_Z)
    return o
  }, [side])
  useFrame((_, dt) => {
    const st = useDuel.getState()
    const known = seat === ME
    let want = 90
    // Darkness = encrypted: a row nobody can place stays unlit until the reveal.
    if (st.phase === 'choosing') want = known ? 60 : 0
    else if (st.phase === 'stepping' || st.phase === 'checking') want = known ? 20 : 0
    else if (st.phase === 'reveal') want = now() - st.revealAt >= RISE_AT ? 120 : known ? 20 : 0
    if (light.current) light.current.intensity += (want - light.current.intensity) * (1 - Math.exp(-Math.min(dt, 0.1) * 7))
  })
  return (
    <>
      <primitive object={target} />
      <spotLight
        ref={light}
        target={target}
        position={[0, 7.5, side * 1.2]}
        color="#fff2d6"
        angle={0.42}
        penumbra={0.6}
        distance={13}
        decay={1.1}
        intensity={90}
        castShadow={side > 0}
        shadow-mapSize={[1024, 1024]}
      />
    </>
  )
}

function CentreSpot() {
  const light = useRef<THREE.SpotLight>(null)
  const target = useMemo(() => new THREE.Object3D(), [])
  useFrame(() => {
    const st = useDuel.getState()
    const dark = st.phase === 'stepping' || st.phase === 'checking'
    const want = dark ? 14 : 40 + 40 * fx.light
    if (light.current) light.current.intensity += (want - light.current.intensity) * 0.06
  })
  return (
    <>
      <primitive object={target} />
      <spotLight ref={light} target={target} position={[0, 8.5, 0]} color="#cfe6ff" angle={0.42} penumbra={0.8} distance={14} decay={1.1} intensity={60} />
    </>
  )
}

export function DuelSet() {
  const finalists = useDuel((s) => s.finalists)
  const game = useDuel((s) => s.game)
  return (
    <group>
      <Platform />
      <Towers />
      <CentreSpot />
      <Podium />
      <Particles />
      {finalists.map((seat, i) => {
        const side = i === 0 ? 1 : -1
        return (
          <group key={`${game}-${seat}`}>
            {[0, 1, 2].map((slot) => (
              <Cover key={slot} seat={seat} side={side} slot={slot} />
            ))}
            <LedWall seat={seat} side={side} />
            <RowSpot seat={seat} side={side} />
            <Paint seat={seat} side={side} />
            {/* Your own tag would fill the frame from behind your row; the HUD has yours. */}
            {seat !== ME && <RowTag seat={seat} side={side} />}
          </group>
        )
      })}
    </group>
  )
}

export function Finalists() {
  const [a, b] = useDuel((s) => s.finalists)
  return (
    <>
      <Finalist key={`f-${a}`} seat={a} side={1} />
      <Finalist key={`f-${b}`} seat={b} side={-1} />
      <Trophy />
    </>
  )
}
