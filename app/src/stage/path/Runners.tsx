import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { pathFace, useFace } from '../faces'
import { drawGlyph } from '../../scene/jumbler/seats'
import { applyPose, findBones, type PoseLayer } from '../../scene/characters/pose'
import { useCharacter, type ClipId } from '../../scene/characters/useCharacter'
import { flash, fx } from '../fx'
import { CAST, ME } from '../trapdoor/round'
import { FIELD_RAIL_X, GANTRY_Y, emitSparks } from './Field'
import { FINISH_STAND_Z, MISS_HANG, PROWS, START_STAND_Z, colX, jumped, rowZ, runwayOf, usePath } from './path'

/** World positions, for the camera. */
export const runnerPositions = CAST.map(() => new THREE.Vector3())

const FACE_FIELD = Math.PI // characters face +Z by default; the crossing runs towards −Z
const WALK = 1.6
const PREP = 0.2
const LAND = 0.28
/** Miss timeline after the hang (seconds). */
const FALL = 0.7
const BOUNCE = 1.3
const WINCH = 1.6
/** Fallback clip-on height if a character has no shoulder bones. */
const HARNESS_Y = 1.3
/** Harness: the two risers run from the shoulders up to a ring this far above them, on the line to the trolley. */
const RISER = 0.62
/** The shoulder clips sit a little above and behind the shoulder joints (on the straps, not inside the arm). */
const CLIP_UP = 0.07
const CLIP_BACK = 0.06
const webbing = new THREE.MeshStandardMaterial({ color: '#15171c', roughness: 0.8, metalness: 0.1 })
const chrome = new THREE.MeshStandardMaterial({ color: '#d5dae3', roughness: 0.22, metalness: 0.95 })
const unitRod = new THREE.CylinderGeometry(1, 1, 1, 6)
const _dir = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)
/** Stretch a unit rod between two points. */
function span(m: THREE.Mesh | null, a: THREE.Vector3, b: THREE.Vector3, radius: number) {
  if (!m) return
  _dir.subVectors(b, a)
  const len = _dir.length()
  m.position.copy(a).addScaledVector(_dir, 0.5)
  m.scale.set(radius, Math.max(len, 1e-4), radius)
  if (len > 1e-4) m.quaternion.setFromUnitVectors(_up, _dir.divideScalar(len))
}

function glyphTexture(seat: number) {
  const c = CAST[seat]
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = c.color
  drawGlyph(ctx, c.glyph, 128)
  ctx.fill()
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

type Mode =
  | { kind: 'stand' }
  | { kind: 'jump'; from: THREE.Vector3; to: THREE.Vector3; t: number; air: number }
  | { kind: 'miss'; over: THREE.Vector3; back: THREE.Vector3; t: number; start: number }

const now = () => performance.now() / 1000
const ease = (k: number) => k * k * (3 - 2 * k)

function Runner({ seat }: { seat: number }) {
  const mine = seat === ME
  const char = useCharacter(CAST[seat].id, mine ? 'idle' : 'nervous')
  useFace(char, () => pathFace(seat))
  const bones = useMemo(() => findBones(char.scene), [char.scene])
  const root = useRef<THREE.Group>(null)
  const cable = useRef<THREE.Mesh>(null)
  const harness = useRef<THREE.Group>(null)
  const riserL = useRef<THREE.Mesh>(null)
  const riserR = useRef<THREE.Mesh>(null)
  const yoke = useRef<THREE.Mesh>(null)
  const ring = useRef<THREE.Mesh>(null)
  const clipL = useRef<THREE.Mesh>(null)
  const clipR = useRef<THREE.Mesh>(null)
  const trolley = useRef<THREE.Group>(null)
  const bridge = useRef<THREE.Mesh>(null)
  const glyph = useRef<THREE.Sprite>(null)
  const lantern = useRef<THREE.PointLight>(null)
  const tex = useMemo(() => glyphTexture(seat), [seat])
  const seed = useMemo(() => Math.random() * 10, [])

  const ctl = useRef({
    pos: new THREE.Vector3(0, 0, START_STAND_Z),
    yaw: FACE_FIELD,
    mode: { kind: 'stand' } as Mode,
    acted: '',
    cheerUntil: 0,
    landedAt: -9,
    spin: 0,
    trolley: new THREE.Vector3(0, GANTRY_Y, START_STAND_Z),
    placed: false,
  })
  const tmp = useMemo(
    () => ({
      target: new THREE.Vector3(),
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      l: new THREE.Vector3(),
      r: new THREE.Vector3(),
      mid: new THREE.Vector3(),
      top: new THREE.Vector3(),
      back: new THREE.Vector3(),
    }),
    [],
  )

  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const st = usePath.getState()
    const s = ctl.current
    const g = root.current
    if (!g) return
    const t = clock.elapsedTime
    const rx = runwayOf(seat, st.runners)
    const laneX = rx ?? 0
    const row = st.row[seat]

    const stand = (r: number, out: THREE.Vector3) => {
      if (r <= 0) return out.set(laneX, 0, START_STAND_Z)
      if (r >= PROWS) return out.set(laneX, 0, FINISH_STAND_Z)
      return out.set(rx === null ? colX(st.trail[r - 1]) : rx, 0, rowZ(r - 1))
    }
    const revealedNow = st.phase === 'reveal' && st.revealAt[seat] > 0
    const committed =
      row < PROWS &&
      // You jump the moment you press Jump, while the step is still being encrypted and sent.
      (mine ? jumped(st) : st.locked[seat]) &&
      (st.phase === 'choosing' || st.phase === 'stepping' || st.phase === 'checking' || (st.phase === 'reveal' && !revealedNow))
    if (committed && rx === null && st.myPick !== null) tmp.target.set(colX(st.myPick), 0, rowZ(row))
    else if (committed && rx !== null) tmp.target.set(rx, 0, rowZ(row))
    else stand(row, tmp.target)

    // New game: everyone back on the start platform.
    if (!s.placed || st.phase === 'loading' || (st.phase === 'intro' && row === 0 && s.pos.z < START_STAND_Z - 0.5)) {
      s.placed = true
      s.mode = { kind: 'stand' }
      stand(0, s.pos)
      s.trolley.set(s.pos.x, GANTRY_Y, s.pos.z)
    }

    // ---- the verdict on this runner ------------------------------------------------------
    const roundKey = `${st.game}-${st.round}`
    if (revealedNow && s.acted !== roundKey) {
      s.acted = roundKey
      if (st.advanced[seat]) {
        s.cheerUntil = st.revealAt[seat] + 2.6
        char.play('victory', { restart: true })
      } else {
        s.mode = { kind: 'miss', over: s.pos.clone(), back: stand(row, new THREE.Vector3()), t: 0, start: st.revealAt[seat] }
      }
    }

    // ---- start a jump when the target moves to another pillar ------------------------------
    if (s.mode.kind === 'stand') {
      const dz = Math.abs(tmp.target.z - s.pos.z)
      const dx = Math.abs(tmp.target.x - s.pos.x)
      if (dz > 0.6 || (dx > 1 && Math.abs(s.pos.z - START_STAND_Z) > 0.5 && Math.abs(s.pos.z - FINISH_STAND_Z) > 0.5)) {
        const dist = Math.hypot(dx, dz)
        s.mode = { kind: 'jump', from: s.pos.clone(), to: tmp.target.clone(), t: 0, air: 0.5 + dist * 0.06 }
      }
    }

    let clip: ClipId = mine ? 'idle' : 'nervous'
    let face = FACE_FIELD
    const pose: PoseLayer = {}
    let bob = 0
    let taut = false
    const m = s.mode

    if (m.kind === 'jump') {
      m.t += dt
      const air0 = PREP
      const air1 = PREP + m.air
      face = Math.atan2(m.to.x - m.from.x, m.to.z - m.from.z)
      clip = 'idle'
      if (m.t < air0) {
        // Gather: crouch and swing the arms back.
        const k = m.t / air0
        pose.crouch = k
        pose.armsUp = -0.25 * k
        bob = -0.18 * k
        s.pos.copy(m.from)
      } else if (m.t < air1) {
        const k = (m.t - air0) / m.air
        s.pos.lerpVectors(m.from, m.to, ease(k))
        const h = 0.75 + 0.1 * m.from.distanceTo(m.to)
        s.pos.y = Math.sin(Math.PI * k) * h
        pose.tuck = Math.sin(Math.PI * k) * 0.85
        pose.armsUp = 0.55 + 0.3 * Math.sin(Math.PI * k)
        pose.lean = 0.15
      } else {
        // Land: absorb.
        const k = Math.min(1, (m.t - air1) / LAND)
        s.pos.copy(m.to)
        pose.crouch = 1 - k
        pose.armsOut = 0.6 * (1 - k)
        bob = -0.18 * (1 - k)
        if (m.t - air1 < dt * 1.5) emitSparks(m.to.x, 0.02, m.to.z, 8, 0.5)
        if (k === 1) {
          s.mode = { kind: 'stand' }
          s.landedAt = now()
          if (mine) flash(0.08)
        }
      }
    } else if (m.kind === 'miss') {
      // Real time, in step with the pillar shattering under them (Field.tsx).
      m.t = now() - m.start
      const t0 = MISS_HANG
      const t1 = t0 + FALL
      const t2 = t1 + BOUNCE
      const t3 = t2 + WINCH
      const bottom = -0.5 * 9.8 * FALL * FALL
      clip = 'idle'
      taut = m.t > t0
      if (m.t < t0) {
        // It's going... arms windmilling for balance.
        s.pos.copy(m.over)
        pose.armsOut = 1
        pose.flail = 0.7
        pose.flailPhase = t * 14
        pose.tilt = Math.sin(t * 9) * 0.25
        pose.lookDown = 0.5
      } else if (m.t < t1) {
        const ft = m.t - t0
        s.pos.copy(m.over)
        s.pos.y = -0.5 * 9.8 * ft * ft
        pose.armsUp = 0.7
        pose.flail = 1
        pose.flailPhase = t * 16
        pose.kick = 1
        if (ft < dt * 1.5) {
          fx.mood = Math.min(1, fx.mood + 0.3)
          if (mine) flash(0.12)
        }
      } else if (m.t < t2) {
        // The cable bites: a hard jolt, then bobbing on the line, hands on the cable.
        const bt = m.t - t1
        s.pos.copy(m.over)
        s.pos.y = bottom + Math.sin(bt * 8) * Math.exp(-bt * 3) * 0.55
        pose.armsUp = 1
        pose.tuck = 0.25 + 0.15 * Math.exp(-bt * 4)
        pose.kick = 0.3 * Math.exp(-bt * 2)
        pose.flailPhase = t * 8
        s.spin += dt * 0.9
      } else if (m.t < t3) {
        const k = ease((m.t - t2) / WINCH)
        s.pos.lerpVectors(m.over, m.back, k)
        s.pos.y = bottom * (1 - k) + Math.sin(Math.PI * k) * 0.7
        pose.armsUp = 1 - 0.5 * k
        pose.tuck = 0.3 + 0.3 * Math.sin(Math.PI * k)
        s.spin *= 1 - k * 0.2
      } else {
        s.pos.copy(m.back)
        s.mode = { kind: 'stand' }
        s.spin = 0
        s.landedAt = now()
      }
      face = FACE_FIELD + s.spin
    } else {
      // Walk or stand.
      const d = tmp.a.subVectors(tmp.target, s.pos)
      d.y = 0
      if (d.length() > 0.05) {
        s.pos.addScaledVector(d.normalize(), Math.min(tmp.target.distanceTo(s.pos), WALK * dt))
        s.pos.y = 0
        clip = 'walk'
        face = Math.atan2(d.x, d.z)
      } else {
        const onPillar = s.pos.z < START_STAND_Z - 0.5 && s.pos.z > FINISH_STAND_Z + 0.5
        const across = row >= PROWS
        const cheering = now() < s.cheerUntil
        if (cheering) clip = 'victory'
        else if (across && st.phase !== 'loading') clip = st.phase === 'results' || now() - s.landedAt < 3 ? 'victory' : 'idle'
        else if (onPillar) {
          // Balancing on a column over the drop: arms out, swaying; worse while it strains.
          const waiting = committed && st.phase !== 'choosing'
          const strain = committed ? (st.phase === 'checking' ? 0.5 + 0.5 * Math.min(1, (now() - st.phaseAt) / 7) : st.phase === 'reveal' ? 1 : 0.3) : 0
          clip = 'idle'
          pose.armsOut = committed ? 0.55 + 0.25 * strain : 0.25
          pose.tilt = Math.sin(t * 2.2 + seed) * (0.04 + 0.09 * strain)
          pose.flail = waiting ? 0.18 * strain : 0
          pose.flailPhase = t * 6 + seed
          pose.lookDown = committed ? 0.35 : 0.15
          pose.lean = 0.05
          if (st.phase === 'checking' || st.phase === 'stepping') bob = -0.06 * strain * (0.5 + 0.5 * Math.sin(t * 3))
        } else clip = mine && st.phase !== 'checking' ? 'idle' : 'nervous'
        if (mine && st.phase === 'choosing' && !jumped(st) && (st.hover ?? st.myPick) !== null && row < PROWS) {
          const c = (st.hover ?? st.myPick)!
          face = Math.atan2(colX(c) - s.pos.x, rowZ(row) - s.pos.z)
        }
        if (across && st.phase === 'results') face = 0
      }
    }

    s.yaw = lerpAngle(s.yaw, face, 1 - Math.exp(-dt * (m.kind === 'miss' ? 20 : 9)))
    char.play(clip, { fade: 0.2 })
    g.position.set(s.pos.x, s.pos.y + bob, s.pos.z)
    g.rotation.y = s.yaw
    applyPose(g, bones, pose)
    runnerPositions[seat].copy(s.pos)

    // ---- safety line: trolley on the gantry follows overhead -------------------------------
    const tk = 1 - Math.exp(-dt * (taut ? 6 : 2.2))
    s.trolley.x += (s.pos.x - s.trolley.x) * tk
    s.trolley.z += (s.pos.z - s.trolley.z) * tk
    const tx = rx === null ? s.trolley.x : rx
    if (trolley.current) trolley.current.position.set(tx, GANTRY_Y - 0.2, s.trolley.z)
    if (bridge.current) bridge.current.position.set(0, GANTRY_Y + 0.05, s.trolley.z)
    // The line is clipped to a harness, not to a point in the air: two risers run from clips on the
    // shoulders (read from the skeleton after this frame's pose, so they follow every crouch, jump and
    // fall) up to a ring, and the cable runs from the ring to the trolley. The ring sits on the straight
    // line from the shoulders to the trolley, so the whole rig stays in one line of pull.
    const top = tmp.top.set(tx, GANTRY_Y - 0.35, s.trolley.z)
    const back = tmp.back.set(-Math.sin(s.yaw), 0, -Math.cos(s.yaw))
    if (bones.LeftArm && bones.RightArm) {
      bones.LeftArm.getWorldPosition(tmp.l).addScaledVector(back, CLIP_BACK)
      bones.RightArm.getWorldPosition(tmp.r).addScaledVector(back, CLIP_BACK)
      tmp.l.y += CLIP_UP
      tmp.r.y += CLIP_UP
    } else {
      tmp.l.set(s.pos.x - 0.17, s.pos.y + bob + HARNESS_Y, s.pos.z)
      tmp.r.set(s.pos.x + 0.17, s.pos.y + bob + HARNESS_Y, s.pos.z)
    }
    const mid = tmp.mid.addVectors(tmp.l, tmp.r).multiplyScalar(0.5)
    // Behind the head, so the risers clear the ears whichever way the runner looks.
    mid.addScaledVector(back, 0.1)
    const hook = tmp.b.copy(top).sub(mid).normalize().multiplyScalar(RISER).add(mid)
    span(riserL.current, tmp.l, hook, 0.011)
    span(riserR.current, tmp.r, hook, 0.011)
    span(yoke.current, tmp.l, tmp.r, 0.014)
    span(cable.current, hook, top, 0.016)
    if (ring.current) {
      ring.current.position.copy(hook)
      ring.current.rotation.set(0, s.yaw, 0)
    }
    clipL.current?.position.copy(tmp.l)
    clipR.current?.position.copy(tmp.r)
    // Once the path is revealed the crossing is over: lines unclipped, so the overhead shot is clean.
    const unclipped = st.phase === 'results' && !!st.shownPath && !!st.advancing
    if (cable.current) cable.current.visible = !unclipped
    if (harness.current) harness.current.visible = !unclipped
    if (trolley.current) trolley.current.visible = !unclipped
    if (bridge.current) bridge.current.visible = !unclipped
    if (glyph.current) glyph.current.visible = !unclipped
    if (lantern.current)
      lantern.current.intensity = (8 + Math.sin(t * 13) * 0.6 + Math.sin(t * 7.3) * 0.5) * (st.phase === 'checking' ? 0.55 + 0.45 * Math.abs(Math.sin(t * 9)) : 1)
  })

  return (
    <>
      <group ref={root}>
        <primitive object={char.scene} />
        <sprite ref={glyph} position={[0, 2.38, 0]} scale={[0.26, 0.26, 0.26]}>
          <spriteMaterial map={tex} transparent toneMapped={false} depthWrite={false} />
        </sprite>
        {mine && (
          <group position={[0.32, 1.05, 0.15]}>
            <pointLight ref={lantern} color="#ffcf8a" distance={7.5} decay={1.6} />
            <mesh>
              <sphereGeometry args={[0.06, 12, 12]} />
              <meshBasicMaterial color="#ffd9a0" toneMapped={false} />
            </mesh>
          </group>
        )}
      </group>
      <mesh ref={cable} geometry={unitRod}>
        <meshStandardMaterial color="#c9ced8" metalness={0.9} roughness={0.25} emissive={CAST[seat].color} emissiveIntensity={0.25} />
      </mesh>
      {/* Harness (world space, driven from the shoulder bones every frame). */}
      <group ref={harness}>
        <mesh ref={riserL} geometry={unitRod} material={webbing} />
        <mesh ref={riserR} geometry={unitRod} material={webbing} />
        {/* Strap across the back of the shoulders, between the two clips. */}
        <mesh ref={yoke} geometry={unitRod} material={webbing} />
        <mesh ref={ring} material={chrome}>
          <torusGeometry args={[0.05, 0.012, 8, 20]} />
        </mesh>
        {[clipL, clipR].map((ref, i) => (
          <mesh key={i} ref={ref}>
            <sphereGeometry args={[0.032, 10, 10]} />
            <meshStandardMaterial color="#20232b" metalness={0.7} roughness={0.35} emissive={CAST[seat].color} emissiveIntensity={0.9} />
          </mesh>
        ))}
      </group>
      <group ref={trolley}>
        <mesh>
          <boxGeometry args={[0.5, 0.32, 0.7]} />
          <meshStandardMaterial color="#2a2f3a" metalness={0.8} roughness={0.35} />
        </mesh>
        <mesh position={[0, -0.17, 0]}>
          <boxGeometry args={[0.3, 0.03, 0.3]} />
          <meshBasicMaterial color={CAST[seat].color} toneMapped={false} />
        </mesh>
      </group>
      {mine && (
        <mesh ref={bridge}>
          <boxGeometry args={[FIELD_RAIL_X * 2 + 0.4, 0.3, 0.32]} />
          <meshStandardMaterial color="#1c2029" metalness={0.85} roughness={0.35} />
        </mesh>
      )}
    </>
  )
}

function lerpAngle(a: number, b: number, t: number) {
  let d = b - a
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}

export function Runners() {
  const runners = usePath((s) => s.runners)
  return (
    <>
      {runners.map((seat) => (
        <Runner key={seat} seat={seat} />
      ))}
    </>
  )
}
