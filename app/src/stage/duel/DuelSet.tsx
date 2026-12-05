import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { duelFace, useFace } from '../faces'
import { applyPose, findBones, type PoseLayer } from '../../scene/characters/pose'
import { useCharacter, type ClipId } from '../../scene/characters/useCharacter'
import { drawGlyph } from '../../scene/jumbler/seats'
import { flash, fx } from '../fx'
import { CAST, ME } from '../trapdoor/round'
import { FIRE_AT, IMPACT_AT, RISE_AT, START_LIVES, livesShown, opponentOf, standing, useDuel, type Verdict } from './duel'

/**
 * The final's set (D41): two rows of three barricades facing each other across the platform.
 * finalists[0] takes the +Z row (side = 1), the other the −Z row (side = −1).
 *
 * What a browser can't know, it doesn't show: an opponent's cover is encrypted until the
 * reveal, so while they choose they're a backlit figure ducking between their covers (a tease,
 * not information), and once they seal they drop out of sight. Your own finalist goes where
 * you send them.
 */
export const GAP = 1.5
/** Covers stand a full arm-and-blaster's length in front of the finalists. */
export const COVER_Z = 2.15
export const STAND_Z = 3.25
const COVER_W = 1.2
const COVER_H = 1.25
const COVER_D = 0.22
const MUZZLE_Y = 1.4
const MUZZLE_FWD = 0.62

export const sideOf = (seat: number) => (useDuel.getState().finalists[0] === seat ? 1 : -1)
export const slotX = (slot: number) => (slot - 1) * GAP
/** Faces of the finalists standing at the middle of their row, for the camera. */
export const faceAt = (s: number) => new THREE.Vector3(0, 1.58, s * STAND_Z)

const now = () => performance.now() / 1000
const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k))
/** Deterministic 0..1 from a few integers (splat placement, burst directions). */
const rnd = (a: number, b = 0, c = 0) => {
  const x = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453
  return x - Math.floor(x)
}

function canvasTex(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return { canvas, ctx: canvas.getContext('2d')!, tex }
}

// ---- the platform -------------------------------------------------------------------------
function Platform() {
  const ring = useRef<THREE.MeshBasicMaterial>(null)
  const line = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(({ clock }) => {
    const st = useDuel.getState()
    const dark = st.phase === 'stepping' || st.phase === 'checking'
    const pulse = dark ? 0.5 + 0.5 * Math.sin(clock.elapsedTime * 3) : 1
    ring.current?.color.setRGB(1.6 * pulse, 0.9 * pulse, 0.25 * pulse)
    line.current?.color.setRGB(0.25 + fx.flash, 0.9 * pulse + fx.flash, 1.1 * pulse + fx.flash)
  })
  return (
    <group>
      <mesh position={[0, -0.16, 0]} receiveShadow>
        <cylinderGeometry args={[4.3, 4.6, 0.32, 64]} />
        <meshStandardMaterial color="#0d0f16" metalness={0.7} roughness={0.35} />
      </mesh>
      <mesh position={[0, 0.002, 0]} rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[4.25, 64]} />
        <meshStandardMaterial color="#151822" metalness={0.6} roughness={0.28} />
      </mesh>
      <mesh position={[0, 0.004, 0]} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[4.2, 4.3, 96]} />
        <meshBasicMaterial ref={ring} color="#ffb020" toneMapped={false} />
      </mesh>
      {/* No man's land: the line the paint crosses. */}
      <mesh position={[0, 0.006, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[7.6, 0.06]} />
        <meshBasicMaterial ref={line} color="#38e1ff" toneMapped={false} />
      </mesh>
      {/* The arena floor around the stage. */}
      <mesh position={[0, -0.6, 0]} rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[17.2, 64]} />
        <meshStandardMaterial color="#0b0d13" metalness={0.6} roughness={0.32} />
      </mesh>
    </group>
  )
}

// ---- covers -------------------------------------------------------------------------------
const MAX_SPLATS = 6
/** Shots that landed on this cover (a miss: the opponent wasn't behind it). */
function splatsOn(history: Verdict[], current: Verdict | null, landed: boolean, seat: number, opp: number, slot: number) {
  const all = current && landed ? [...history.filter((v) => v.round !== current.round), current] : history
  return all.filter((v) => v.shot[opp] === slot && !v.hit[seat]).slice(-MAX_SPLATS)
}

function Cover({ seat, side, slot }: { seat: number; side: number; slot: number }) {
  const body = useRef<THREE.Group>(null)
  const top = useRef<THREE.MeshBasicMaterial>(null)
  const target = useRef<THREE.Mesh>(null)
  const splats = useRef<(THREE.Mesh | null)[]>([])
  const fall = useRef(0)
  const seatColor = useMemo(() => new THREE.Color(CAST[seat].color), [seat])
  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const st = useDuel.getState()
    const opp = opponentOf(st, seat)
    const t = now()
    // Destroyed: it tips forward into no man's land and goes dark.
    const broken = st.broken[seat] === slot
    const was = fall.current
    fall.current = broken ? Math.min(1, fall.current + dt / 0.7) : 0
    if (broken && was === 0) flash(0.5)
    if (body.current) {
      const f = ease(fall.current)
      body.current.rotation.x = -side * f * (Math.PI / 2 - 0.06)
      body.current.position.y = -f * 0.02
    }
    const pending = st.phase === 'choosing' || st.phase === 'stepping' || st.phase === 'checking'
    // Your own choice glows in your colour; nobody else's is known.
    const mine = seat === ME && pending && st.myHide === slot
    const glow = broken ? 0.04 : mine ? 2.2 + 0.5 * Math.sin(clock.elapsedTime * 5) : 0.55
    top.current?.color.copy(seatColor).multiplyScalar(glow)
    if (target.current) {
      const aimed = opp === ME && pending && st.myShot === slot && !broken
      target.current.visible = aimed
      target.current.rotation.z = clock.elapsedTime * 0.9
    }
    const landed = st.phase === 'reveal' && t - st.revealAt >= IMPACT_AT
    const list = broken ? [] : splatsOn(st.history, st.verdict, landed || st.phase === 'results', seat, opp, slot)
    splats.current.forEach((m, i) => {
      if (!m) return
      const v = list[i]
      m.visible = !!v
      if (!v) return
      const fresh = v === st.verdict && st.phase === 'reveal' ? ease((t - st.revealAt - IMPACT_AT) / 0.18) : 1
      const r = (0.17 + 0.1 * rnd(v.round, slot, 1)) * (0.4 + 0.6 * fresh)
      m.scale.set(r * (0.85 + 0.4 * rnd(v.round, slot, 2)), r, 1)
      m.position.set((rnd(v.round, slot, 3) - 0.5) * 0.7, 0.55 + rnd(v.round, slot, 4) * 0.5, COVER_D / 2 + 0.004 + i * 0.002)
      m.rotation.z = rnd(v.round, slot, 5) * 6.28
    })
  })
  const oppColor = useDuel((s) => CAST[opponentOf(s, seat)].color)
  // The front faces the middle of the platform.
  return (
    <group position={[slotX(slot), 0, side * COVER_Z]} rotation-y={side > 0 ? Math.PI : 0}>
      <group ref={body}>
        <mesh position={[0, COVER_H / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[COVER_W, COVER_H, COVER_D]} />
          <meshStandardMaterial color="#1a1e2a" metalness={0.75} roughness={0.32} />
        </mesh>
        {/* Feet. */}
        {[-1, 1].map((k) => (
          <mesh key={k} position={[k * (COVER_W / 2 - 0.12), 0.04, 0]} castShadow>
            <boxGeometry args={[0.16, 0.08, 0.62]} />
            <meshStandardMaterial color="#0e1017" metalness={0.8} roughness={0.3} />
          </mesh>
        ))}
        {/* Hazard chevrons on the front. */}
        {[0.28, 0.5].map((y) => (
          <mesh key={y} position={[0, y, COVER_D / 2 + 0.002]}>
            <planeGeometry args={[COVER_W - 0.16, 0.05]} />
            <meshBasicMaterial color="#2a3142" toneMapped={false} />
          </mesh>
        ))}
        {/* The owner's colour along the top edge. */}
        <mesh position={[0, COVER_H + 0.02, 0]}>
          <boxGeometry args={[COVER_W, 0.04, COVER_D + 0.02]} />
          <meshBasicMaterial ref={top} color={CAST[seat].color} toneMapped={false} />
        </mesh>
        {/* Your target. */}
        <mesh ref={target} position={[0, COVER_H * 0.56, COVER_D / 2 + 0.03]} visible={false}>
          <ringGeometry args={[0.24, 0.3, 4, 1]} />
          <meshBasicMaterial color="#ff4d3d" toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
        {Array.from({ length: MAX_SPLATS }, (_, i) => (
          <mesh key={i} ref={(m) => void (splats.current[i] = m)} visible={false}>
            <circleGeometry args={[1, 18]} />
            <meshBasicMaterial color={oppColor} toneMapped={false} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

// ---- backlight ----------------------------------------------------------------------------
/** A light wall behind a row. A finalist who hasn't sealed yet moves in front of it as a dark figure. */
function Backlight({ seat, side }: { seat: number; side: number }) {
  const mat = useRef<THREE.MeshBasicMaterial>(null)
  const color = useMemo(() => new THREE.Color(CAST[seat].color), [seat])
  const tex = useMemo(() => {
    const { ctx, canvas, tex: t } = canvasTex(256, 64)
    const g = ctx.createLinearGradient(0, 0, 0, canvas.height)
    g.addColorStop(0, '#404040')
    g.addColorStop(0.55, '#ffffff')
    g.addColorStop(1, '#8a8a8a')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = 'rgba(0,0,0,0.28)'
    for (let x = 0; x < canvas.width; x += 16) ctx.fillRect(x, 0, 2, canvas.height)
    t.needsUpdate = true
    return t
  }, [])
  // The near wall stays low so the camera behind it sees the floor.
  const h = side > 0 ? 0.45 : 1.9
  const level = useRef(0.5)
  useFrame(({ clock }, dt) => {
    const st = useDuel.getState()
    let want = 0.5
    if (st.phase === 'choosing') want = st.locked[seat] ? 0.16 + 0.05 * Math.sin(clock.elapsedTime * 17) : 0.95
    else if (st.phase === 'stepping' || st.phase === 'checking') want = 0.08
    else if (st.phase === 'reveal') want = 0.55 + fx.flash
    level.current += (want - level.current) * (1 - Math.exp(-Math.min(dt, 0.1) * 6))
    mat.current?.color.copy(color).multiplyScalar(level.current)
  })
  return (
    <group position={[0, 0, side * (STAND_Z + 0.95)]} rotation-y={side > 0 ? Math.PI : 0}>
      <mesh position={[0, h / 2 - 0.3, 0]}>
        <planeGeometry args={[4.9, h + 0.6]} />
        <meshBasicMaterial ref={mat} map={tex} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, h + 0.33, 0]}>
        <boxGeometry args={[5.05, 0.08, 0.1]} />
        <meshStandardMaterial color="#0e1017" metalness={0.8} roughness={0.3} />
      </mesh>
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
    // Lives: three lamps.
    for (let i = 0; i < START_LIVES; i++) {
      ctx.beginPath()
      ctx.arc(52 + i * 54, 146, 19, 0, Math.PI * 2)
      ctx.fillStyle = i < lives ? CAST[seat].color : 'rgba(255,255,255,0.1)'
      ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'
      ctx.lineWidth = 3
      ctx.stroke()
    }
    ctx.fillStyle = status === 'SEALED' ? '#7fdcff' : status === 'CHAMPION' ? '#8EE04A' : status === 'SUDDEN DEATH' ? '#ff6b7a' : '#aab3c5'
    ctx.font = '600 40px "Barlow Condensed", sans-serif'
    ctx.fillText(status, 216, 148)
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

/**
 * A paint blaster, built to sit in a Mixamo right hand: the hand bone's +Y runs from the wrist
 * along the fingers, so the grip lies in the palm and the barrel points where the hand points.
 */
function buildBlaster(color: string) {
  const g = new THREE.Group()
  // Light body, so it reads against the dark set from across the arena.
  const dark = new THREE.MeshStandardMaterial({ color: '#e6eaf2', emissive: '#aab4c8', emissiveIntensity: 0.35, metalness: 0.3, roughness: 0.4 })
  const paint = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9, roughness: 0.35 })
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.castShadow = true
    g.add(m)
    return m
  }
  // Grip, in the palm.
  add(new THREE.BoxGeometry(0.045, 0.11, 0.06), dark, 0, 0.085, 0)
  // Body and barrel, above the knuckles, pointing along the fingers.
  add(new THREE.BoxGeometry(0.055, 0.2, 0.07), dark, 0, 0.14, BLASTER_UP)
  add(new THREE.CylinderGeometry(0.022, 0.026, 0.26, 12), dark, 0, 0.36, BLASTER_UP)
  add(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 12), paint, 0, 0.48, BLASTER_UP)
  // Paint hopper on top.
  add(new THREE.SphereGeometry(0.06, 14, 10), paint, 0, 0.12, BLASTER_UP + 0.08)
  const tip = new THREE.Object3D()
  tip.name = 'muzzle'
  tip.position.set(0, 0.5, BLASTER_UP)
  g.add(tip)
  return g
}
/** Drawn a little over life-size, like a prop made for television. */
const BLASTER_SIZE = 1.3
/** Offset of the barrel from the palm, along the hand bone's Z (the back of the hand). */
const BLASTER_UP = 0.05

// ---- the finalists ------------------------------------------------------------------------
const _dir = new THREE.Vector3()
const _scale = new THREE.Vector3()
const _aim = new THREE.Vector3()
const _joint = new THREE.Vector3()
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

    if (st.champion !== null) {
      visible = true
      crouch = 0
      aim = 0
      if (s.champKey !== `${st.game}`) {
        s.champKey = `${st.game}`
        s.champAt = t
        s.until = Infinity
        char.play(st.champion === seat ? 'victory' : 'defeated', { restart: true, fade: 0.3 })
      } else if (st.champion === seat && t - s.champAt > 4.5) {
        s.champAt = t
        char.play('victory', { restart: true, fade: 0.3 })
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

    if (t > s.until) {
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
    g.position.set(s.x, -0.55 * s.crouch, side * (STAND_Z + 0.3 * s.stagger))
    g.rotation.y = s.yaw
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
    applyPose(g, bones, pose)

    if (!reacting && bones.RightArm && bones.LeftArm) {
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
    // Your own finalist stays lit; an unsealed opponent is only a shape against their light wall.
    if (rim.current) {
      const lit = known || st.phase === 'reveal' || st.phase === 'results' || st.phase === 'intro' || st.phase === 'loading'
      const want = lit ? 6 : 0.4
      rim.current.intensity += (want - rim.current.intensity) * (1 - Math.exp(-dt * 6))
    }
  })
  return (
    <group ref={root} position={[0, 0, side * STAND_Z]} rotation-y={side > 0 ? Math.PI : 0}>
      <primitive object={char.scene} />
      {/* Rim light in their colour, from behind. */}
      <pointLight ref={rim} position={[0, 2.4, -0.9]} color={CAST[seat].color} intensity={6} distance={4} decay={2} />
    </group>
  )
}

// ---- paint --------------------------------------------------------------------------------
const DROPS = 16
const _from = new THREE.Vector3()
const _to = new THREE.Vector3()

/** One finalist's shot: a paint ball across the platform, then the splash where it lands. */
function Paint({ seat, side }: { seat: number; side: number }) {
  const ball = useRef<THREE.Mesh>(null)
  const drops = useRef<(THREE.Mesh | null)[]>([])
  const fired = useRef('')
  const fromAt = useRef(new THREE.Vector3())
  useFrame(() => {
    const st = useDuel.getState()
    const v = st.verdict
    const k = now() - st.revealAt
    const live = st.phase === 'reveal' && !!v
    if (ball.current) ball.current.visible = false
    if (!live || !v) {
      for (const d of drops.current) if (d) d.visible = false
      return
    }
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
    const u = (k - FIRE_AT) / (IMPACT_AT - FIRE_AT)
    if (k >= FIRE_AT && fired.current !== `${st.game}-${v.round}`) {
      fired.current = `${st.game}-${v.round}`
      flash(0.45)
    }
    if (ball.current && u >= 0 && u < 1) {
      ball.current.visible = true
      ball.current.position.lerpVectors(_from, _to, u)
      ball.current.position.y += Math.sin(u * Math.PI) * 0.12
    }
    const age = k - IMPACT_AT
    drops.current.forEach((d, i) => {
      if (!d) return
      d.visible = age >= 0 && age < 0.9
      if (!d.visible) return
      // Splash back towards the shooter, in a cone.
      _dir.set((rnd(i, v.round, 1) - 0.5) * 2.2, rnd(i, v.round, 2) * 1.8 + 0.2, side * (0.4 + rnd(i, v.round, 3) * 1.6))
      const sp = (hit ? 2.4 : 1.7) * (0.5 + rnd(i, v.round, 4))
      d.position.set(_to.x + _dir.x * sp * age, _to.y + _dir.y * sp * age - 4.9 * age * age, _to.z + _dir.z * sp * age)
      d.scale.setScalar((0.035 + 0.04 * rnd(i, v.round, 5)) * (1 - age / 0.9))
    })
  })
  return (
    <>
      <mesh ref={ball} visible={false}>
        <sphereGeometry args={[0.075, 14, 10]} />
        <meshBasicMaterial color={CAST[seat].color} toneMapped={false} />
      </mesh>
      {Array.from({ length: DROPS }, (_, i) => (
        <mesh key={i} ref={(m) => void (drops.current[i] = m)} visible={false}>
          <sphereGeometry args={[1, 8, 6]} />
          <meshBasicMaterial color={CAST[seat].color} toneMapped={false} />
        </mesh>
      ))}
    </>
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
    let want = 110
    // Darkness = encrypted: a row nobody can place stays unlit until the reveal.
    if (st.phase === 'choosing') want = known ? 80 : 0
    else if (st.phase === 'stepping' || st.phase === 'checking') want = known ? 22 : 0
    else if (st.phase === 'reveal') want = now() - st.revealAt >= RISE_AT ? 150 : known ? 22 : 0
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
        intensity={110}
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
    const want = dark ? 12 : 40 + 40 * fx.light
    if (light.current) light.current.intensity += (want - light.current.intensity) * 0.06
  })
  return (
    <>
      <primitive object={target} />
      <spotLight ref={light} target={target} position={[0, 8.5, 0]} color="#cfe6ff" angle={0.3} penumbra={0.7} distance={14} decay={1.1} intensity={60} />
    </>
  )
}

export function DuelSet() {
  const finalists = useDuel((s) => s.finalists)
  const game = useDuel((s) => s.game)
  return (
    <group>
      <Platform />
      <CentreSpot />
      {finalists.map((seat, i) => {
        const side = i === 0 ? 1 : -1
        return (
          <group key={`${game}-${seat}`}>
            {[0, 1, 2].map((slot) => (
              <Cover key={slot} seat={seat} side={side} slot={slot} />
            ))}
            <Backlight seat={seat} side={side} />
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
    </>
  )
}
