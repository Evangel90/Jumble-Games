import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { floorFace, useFace } from '../faces'
import { hostTalking } from '../shots'
import { drawGlyph } from '../../scene/jumbler/seats'
import { useHostActing } from '../hostActing'
import { useCharacter, type ClipId } from '../../scene/characters/useCharacter'
import { flash, fx } from '../fx'
import { CAST, HOST_ID, ME, homeOf, tileAt, tileCenter, useRound } from './round'
import { usePath } from '../path/path'
import { useDuel } from '../duel/duel'

/** Game 2 phases mapped onto the host's Game 1 cues. */
const hostView = (p: { phase: string; revealed: number }) => ({
  phase: p.phase === 'checking' ? 'blackout' : p.phase,
  revealed: p.revealed,
})

const WALK_SPEED = 1.45
/** Brisk march out to the tiles after the verdict. */
const WALKOUT_SPEED = 3.1
const FACE_CAMERA = 0 // characters face +Z (towards the audience camera)
const FACE_FLOOR = Math.PI

/** Where every contestant's world position lives, so the camera can follow "you". */
export const seatPositions = CAST.map(() => new THREE.Vector3())
/** The tile each contestant is standing still on (-1 if walking, on the ledge, or falling). */
export const standingOn = CAST.map(() => -1)

function badgeTexture(seat: number) {
  const c = CAST[seat]
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'rgba(0,0,0,0)'
  ctx.fillRect(0, 0, 128, 128)
  ctx.fillStyle = c.color
  drawGlyph(ctx, c.glyph, 128)
  ctx.fill()
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** Hip height: falls tumble around the body's centre, not the feet. */
const HIP = 0.95

function Contestant({ seat }: { seat: number }) {
  const c = CAST[seat]
  const char = useCharacter(c.id, seat === ME ? 'idle' : 'nervous')
  useFace(char, () => floorFace(seat))
  const root = useRef<THREE.Group>(null)
  const pivot = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const badge = useRef<THREE.Mesh>(null)
  const badgeMat = useRef<THREE.MeshBasicMaterial>(null)
  const tex = useMemo(() => badgeTexture(seat), [seat])
  const spine = useMemo(() => char.scene.getObjectByName('mixamorigSpine2') ?? null, [char.scene])

  // Controller state (mutable, per frame).
  const ctl = useRef({
    pos: new THREE.Vector3(...homeOf(seat)),
    yaw: FACE_CAMERA,
    vy: 0,
    visible: true,
    falling: false,
    /** Choosing: where a bot is pacing to while it makes up its mind. */
    wander: new THREE.Vector3(),
    wanderFace: 0,
    wanderAt: 0,
    /** Seconds since this contestant's fall started. */
    fallT: 0,
    tumble: 0,
    spin: 0,
    lastPhase: '',
    /** game-round in which this contestant's fall was started (so it starts exactly once). */
    fellIn: '',
  })

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const st = useRound.getState()
    const s = ctl.current
    const g = root.current
    if (!g) return
    const isMe = seat === ME
    const home = new THREE.Vector3(...homeOf(seat))
    const at = (t: number) => (t >= 0 ? new THREE.Vector3(...tileCenter(t)) : home)

    // ---- phase entry ---------------------------------------------------------------
    if (st.phase !== s.lastPhase) {
      if (st.phase === 'choosing' || st.phase === 'intro' || st.phase === 'loading') {
        // A new round (or a new game): whoever fell stays down the pit, everyone else
        // stands where the last round left them.
        s.falling = false
        s.vy = 0
        s.wander.copy(at(st.standing[seat]))
        s.wanderAt = performance.now() / 1000 + Math.random() * 1.5
        s.visible = st.alive[seat]
        s.pos.copy(at(st.standing[seat]))
      }
      // Slow machines may still be mid-walk when the lights come back: be on your tile.
      if (st.phase === 'reveal' && isMe && st.inRound[ME] && st.myPick !== null) s.pos.set(...tileCenter(st.myPick))
      s.lastPhase = st.phase
    }

    const inRound = st.inRound[seat]
    const revealedIdx = st.revealOrder.indexOf(seat)
    const verdictOut = st.phase === 'reveal' || st.phase === 'rescue' || (st.phase === 'results' && !st.advancing)
    const isRevealed = verdictOut && inRound && revealedIdx >= 0 && revealedIdx < st.revealed
    const roundKey = `${st.game}-${st.round}`

    // ---- decide where to be and what to play -----------------------------------------
    let target: THREE.Vector3 | null = null
    let idleClip: ClipId = 'idle'
    let faceWhenStill = FACE_CAMERA
    let speed = WALK_SPEED

    switch (st.phase) {
      case 'loading':
      case 'intro':
        idleClip = isMe ? 'idle' : 'nervous'
        target = home
        break
      case 'choosing':
        if (isMe && st.myPick !== null) {
          target = at(st.myPick)
          idleClip = 'nervous'
        } else if (!isMe && st.committed[seat]) {
          // Bots pick in the open (D33): straight out to the tile they chose.
          target = at(st.botPlan[seat])
          idleClip = 'nervous'
        } else if (!isMe && st.alive[seat]) {
          // A moment of deliberation before committing: pacing, leaning over the floor.
          const now = performance.now() / 1000
          if (now > s.wanderAt) {
            s.wanderAt = now + 1.6 + Math.random() * 2.6
            if (st.standing[seat] < 0) {
              const lean = Math.random() < 0.55
              s.wander.set(home.x + (Math.random() - 0.5) * 0.6, 0, lean ? home.z - 0.55 - Math.random() * 0.3 : home.z + Math.random() * 0.25)
              s.wanderFace = lean ? FACE_FLOOR + (Math.random() - 0.5) * 0.9 : FACE_CAMERA + (Math.random() - 0.5) * 1.4
            } else {
              const base = at(st.standing[seat])
              s.wander.set(base.x + (Math.random() - 0.5) * 0.4, 0, base.z + (Math.random() - 0.5) * 0.4)
              s.wanderFace = Math.random() * Math.PI * 2
            }
          }
          target = s.wander
          faceWhenStill = s.wanderFace
          idleClip = 'nervous'
          speed = 0.85
        } else {
          target = at(st.standing[seat])
          idleClip = isMe ? 'idle' : 'nervous'
        }
        break
      case 'stepping':
      case 'blackout':
        if (!inRound) break
        // Everyone waits on their tile in the dark while the chain decides.
        target = at(isMe ? st.myPick! : st.botPlan[seat])
        idleClip = 'nervous'
        break
      case 'reveal':
      case 'rescue':
      case 'results':
        if (st.advancing) {
          // Game 1 is over: the four going through line up on the ledge.
          if (st.advancing.includes(seat)) {
            target = home
            idleClip = fx.t > 5 ? 'idle' : 'victory'
          }
          break
        }
        if (!inRound) break
        {
          // The verdict is public (D27): every pick is known, so everyone walks out to theirs.
          const tile = at(st.picks[seat])
          if (!isRevealed) {
            target = tile
            idleClip = 'nervous'
            speed = WALKOUT_SPEED
            break
          }
          const wheelIdx = st.rescued.indexOf(seat)
          if (st.survived[seat]) {
            target = tile
            idleClip = st.phase === 'results' && fx.t > 4 ? 'idle' : 'victory'
          } else if (st.hold && (!st.dropped || wheelIdx >= 0)) {
            // Held on a shut trapdoor while the wheel decides (D30).
            target = tile
            idleClip = wheelIdx >= 0 && wheelIdx < st.spun ? 'victory' : 'nervous'
          } else {
            // Derived from state, not from a one-frame transition, so a dropped frame
            // can never leave someone standing on an open trapdoor.
            if (s.fellIn !== roundKey) {
              s.fellIn = roundKey
              // Make sure they're over the hole when it opens.
              s.pos.set(tile.x, 0, tile.z)
              s.falling = true
              s.vy = 0
              s.fallT = 0
              s.tumble = (Math.random() < 0.5 ? -1 : 1) * (0.12 + Math.random() * 0.12)
              s.spin = (Math.random() - 0.5) * 2.4
              flash(0.15)
              fx.pit = Math.min(1.4, fx.pit + 0.9)
              fx.pitCamUntil = performance.now() + 3200
            }
            idleClip = 'nervous'
          }
        }
        break
    }

    // ---- integrate -------------------------------------------------------------------
    let moving = false
    let clip: ClipId = idleClip
    if (s.falling) {
      s.fallT += dt
      // The trapdoor swings open under them, a half-beat of hang time, then gravity.
      if (s.fallT > 0.42) {
        s.vy -= 9.8 * dt
        s.pos.y += s.vy * dt
        s.yaw += s.spin * dt
      }
      if (s.pos.y < -15) {
        s.visible = false
        s.vy = 0
      }
      // Upright and narrow: knees up, arms scrabbling, so the whole body fits the shaft.
      // (The Mixamo "fall" clip is a spread-eagle skydive, wider than a trapdoor.)
      clip = s.fallT > 0.42 ? 'climb' : 'nervous'
    } else if (target) {
      const d = new THREE.Vector3().subVectors(target, s.pos)
      d.y = 0
      const dist = d.length()
      if (dist > 0.05) {
        moving = true
        const stepLen = Math.min(dist, speed * dt)
        s.pos.addScaledVector(d.normalize(), stepLen)
        const want = Math.atan2(d.x, d.z)
        s.yaw = lerpAngle(s.yaw, want, 1 - Math.exp(-dt * 10))
        clip = 'walk'
      } else {
        s.yaw = lerpAngle(s.yaw, faceWhenStill, 1 - Math.exp(-dt * 4))
      }
    }
    char.play(clip, { timeScale: moving ? speed / WALK_SPEED : s.falling ? 1.9 : 1, fade: s.falling ? 0.12 : undefined })

    g.position.copy(s.pos)
    g.rotation.y = s.yaw
    // Tip a little as the drop picks up speed, around the hips so the whole body stays
    // inside the shaft (pivoting at the feet swung heads under the neighbouring tiles).
    if (pivot.current) pivot.current.rotation.x = s.falling ? Math.min(1, Math.max(0, -s.vy) * 0.12) * s.tumble : 0
    g.visible = s.visible && (inRound || st.alive[seat] || st.phase === 'loading' || st.phase === 'intro' || !!st.advancing?.includes(seat))
    seatPositions[seat].copy(s.pos)
    // A tile only lights up in someone's colour once they're standing on it.
    standingOn[seat] = !moving && !s.falling && s.visible && s.pos.y > -0.01 ? tileAt(s.pos.x, s.pos.z) : -1

    // Chest badge follows the Spine2 bone, pushed out along the body's facing.
    if (badge.current && spine && body.current) {
      spine.getWorldPosition(badge.current.position)
      body.current.worldToLocal(badge.current.position)
      badge.current.position.z += 0.2
      badge.current.position.y -= 0.02
    }
    if (badgeMat.current) {
      const glow = 1.2 + 1.6 * (1 - fx.light) + (isMe ? 0.6 : 0)
      badgeMat.current.color.setScalar(glow)
    }
  })

  return (
    <group ref={root}>
      <group ref={pivot} position={[0, HIP, 0]}>
        <group ref={body} position={[0, -HIP, 0]}>
          <primitive object={char.scene} />
          <mesh ref={badge}>
            <planeGeometry args={[0.1, 0.1]} />
            <meshBasicMaterial ref={badgeMat} map={tex} transparent alphaTest={0.3} toneMapped={false} />
          </mesh>
        </group>
      </group>
    </group>
  )
}

function lerpAngle(a: number, b: number, t: number) {
  let d = b - a
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}

export function Host({
  position,
  yaw,
  phaseSource = 'round',
  lookAt,
  pointAt,
}: {
  position: [number, number, number]
  yaw: number
  /** Which game's director drives the host. */
  phaseSource?: 'round' | 'path' | 'duel'
  /** Where the action is (he follows it with his head and shoulders). */
  lookAt?: () => THREE.Vector3 | null
  /** Point at this while it returns something. */
  pointAt?: () => THREE.Vector3 | null
}) {
  const char = useCharacter(HOST_ID, 'idle')
  const last = useRef('')
  const talkingRef = useRef(false)
  const body = useRef<THREE.Group>(null)
  useHostActing(char.scene, { body, lookAt: lookAt ?? (phaseSource === 'round' ? round1Look : stageCentre), pointAt: pointAt ?? (phaseSource === 'round' ? round1Point : undefined) })
  useFrame(() => {
    const st =
      phaseSource === 'path'
        ? hostView(usePath.getState())
        : phaseSource === 'duel'
          ? hostView({ phase: useDuel.getState().phase, revealed: 0 })
          : useRound.getState()
    const talking = hostTalking()
    if (talking !== talkingRef.current) {
      talkingRef.current = talking
      char.setTalking(talking)
    }
    const key = st.phase + (st.phase === 'reveal' ? st.revealed : '')
    if (key === last.current) return
    last.current = key
    switch (st.phase) {
      case 'intro':
        char.play('victory', { restart: true })
        break
      case 'choosing':
        char.play('idle')
        break
      case 'stepping':
        char.play('button', { restart: true })
        break
      case 'blackout':
        char.play('nervous')
        break
      case 'reveal': {
        // Reacts to each verdict: hands to head for a fall, a fist pump for a survivor.
        const r = phaseSource === 'round' ? useRound.getState() : null
        const seat = r && r.revealed > 0 ? r.revealOrder[r.revealed - 1] : -1
        if (seat < 0) char.play('nervous')
        else if (!r!.survived[seat] && !r!.hold) char.play('defeated', { restart: true, fade: 0.25 })
        else char.play('victory', { restart: true, fade: 0.3, timeScale: 1.3 })
        break
      }
      case 'rescue':
      case 'results':
        char.play('victory', { restart: true })
        break
    }
  })
  return (
    <group position={position} rotation-y={yaw}>
      <group ref={body}>
        <primitive object={char.scene} />
      </group>
    </group>
  )
}

const FLOOR_CENTRE = new THREE.Vector3(0, 0.5, 0)
const STAGE_CENTRE = new THREE.Vector3(0, 1.1, 0)
const stageCentre = () => STAGE_CENTRE
const hostTmp = new THREE.Vector3()
/** Game 1: the host watches the floor, and the contestant being revealed. */
function round1Look() {
  const st = useRound.getState()
  if (st.phase === 'reveal' && st.revealed > 0) return hostTmp.copy(seatPositions[st.revealOrder[st.revealed - 1]]).setY(1.4)
  return FLOOR_CENTRE
}
/** Game 1: points at each contestant as their verdict lands (first 1.6 s). */
function round1Point() {
  const st = useRound.getState()
  if (st.phase !== 'reveal' || st.revealed === 0) return null
  if (performance.now() / 1000 - st.revealedAt > 1.6) return null
  return hostTmp.copy(seatPositions[st.revealOrder[st.revealed - 1]]).setY(1.2)
}

export function Contestants() {
  return (
    <>
      {CAST.map((c) => (
        <Contestant key={c.id} seat={c.seat} />
      ))}
    </>
  )
}

// Dev-only handle for scripted walkthroughs (puppeteer).
if (import.meta.env.DEV) (window as unknown as { __seats: typeof seatPositions }).__seats = seatPositions
