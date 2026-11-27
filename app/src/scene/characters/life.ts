import * as THREE from 'three'
import type { ClipId } from './useCharacter'

/**
 * "Life" layer for every character, applied right after the AnimationMixer each frame:
 *
 *  - Faces: blinks (with the odd double blink), expressions blended from ARKit face units
 *    (MakeHuman faceunits01, baked into the contestant GLBs as morph targets), and a talking
 *    mouth. Each clip implies a default mood (victory → cheer, defeated → sad, nervous → tense,
 *    fall → shock), so faces react with no extra wiring; `expression()` overrides it.
 *  - Gaze: the eyes (bones added at build time) and, partly, the neck and head turn towards a
 *    target with natural limits, small saccades and a slow wander. It also lifts the head out
 *    of the clips' downcast idle so faces read on camera.
 *
 * Characters without face morphs or eye bones (the Mixamo host) still get head aim, nods while
 * talking and posture; the face parts are simply skipped.
 */

export type Expression =
  | 'neutral'
  | 'smile'
  | 'joy'
  | 'cheer'
  | 'relief'
  | 'focus'
  | 'tense'
  | 'fear'
  | 'shock'
  | 'sad'
  | 'smirk'

type Units = Partial<Record<string, number>>

const SMILE: Units = { mouthSmileLeft: 0.7, mouthSmileRight: 0.7, cheekSquintLeft: 0.35, cheekSquintRight: 0.35, eyeSquintLeft: 0.15, eyeSquintRight: 0.15 }

export const EXPRESSIONS: Record<Expression, Units> = {
  neutral: {},
  smile: SMILE,
  joy: { ...SMILE, mouthSmileLeft: 1, mouthSmileRight: 1, jawOpen: 0.22, cheekSquintLeft: 0.7, cheekSquintRight: 0.7, eyeSquintLeft: 0.35, eyeSquintRight: 0.35, browOuterUpLeft: 0.2, browOuterUpRight: 0.2 },
  cheer: { mouthSmileLeft: 0.75, mouthSmileRight: 0.75, jawOpen: 0.6, cheekSquintLeft: 0.7, cheekSquintRight: 0.7, eyeSquintLeft: 0.45, eyeSquintRight: 0.45, browOuterUpLeft: 0.4, browOuterUpRight: 0.4, mouthUpperUpLeft: 0.3, mouthUpperUpRight: 0.3 },
  relief: { mouthSmileLeft: 0.4, mouthSmileRight: 0.4, browInnerUp: 0.45, jawOpen: 0.08, eyeBlinkLeft: 0.18, eyeBlinkRight: 0.18 },
  focus: { browDownLeft: 0.5, browDownRight: 0.5, mouthPressLeft: 0.4, mouthPressRight: 0.4, eyeSquintLeft: 0.3, eyeSquintRight: 0.3 },
  tense: { browInnerUp: 0.45, browDownLeft: 0.15, browDownRight: 0.15, mouthPressLeft: 0.5, mouthPressRight: 0.5, mouthStretchLeft: 0.2, mouthStretchRight: 0.2, mouthRollLower: 0.2 },
  fear: { browInnerUp: 0.9, browOuterUpLeft: 0.35, browOuterUpRight: 0.35, eyeWideLeft: 0.7, eyeWideRight: 0.7, mouthStretchLeft: 0.55, mouthStretchRight: 0.55, jawOpen: 0.12 },
  shock: { browInnerUp: 0.75, browOuterUpLeft: 0.85, browOuterUpRight: 0.85, eyeWideLeft: 1, eyeWideRight: 1, jawOpen: 0.55, mouthFunnel: 0.3 },
  sad: { browInnerUp: 0.65, mouthFrownLeft: 0.7, mouthFrownRight: 0.7, mouthPressLeft: 0.2, mouthPressRight: 0.2, eyeBlinkLeft: 0.22, eyeBlinkRight: 0.22, mouthShrugUpper: 0.2 },
  smirk: { mouthSmileLeft: 0.6, mouthSmileRight: 0.1, cheekSquintLeft: 0.3, browDownRight: 0.2, eyeSquintLeft: 0.2 },
}

/** The mood each clip implies when nobody has set an expression. */
const CLIP_MOOD: Partial<Record<ClipId, Expression>> = {
  victory: 'cheer',
  defeated: 'sad',
  nervous: 'tense',
  fall: 'shock',
  climb: 'focus',
  button: 'focus',
}
/** How much the head may turn to the gaze target during each clip (falls and slumps keep the clip). */
const CLIP_AIM: Record<ClipId, number> = { idle: 1, nervous: 0.85, walk: 0.55, button: 0.6, victory: 0.35, defeated: 0, fall: 0, climb: 0.25, sit: 0.85 }
/** Chest lift against the clips' hunch. */
const CLIP_POSTURE: Partial<Record<ClipId, number>> = { idle: 1, nervous: 0.7, walk: 0.5, sit: 0.4 }

export type GazeTarget = THREE.Vector3 | 'camera' | null

const UP = new THREE.Vector3(0, 1, 0)
const AX = new THREE.Vector3(1, 0, 0)
const FWD = new THREE.Vector3(0, 0, 1)
const _q = new THREE.Quaternion()
const _q2 = new THREE.Quaternion()
const _p = new THREE.Quaternion()
const _rootQ = new THREE.Quaternion()
const _rootQi = new THREE.Quaternion()
const _v = new THREE.Vector3()
const _d = new THREE.Vector3()
const _f = new THREE.Vector3()
const _axis = new THREE.Vector3()

const findBone = (root: THREE.Object3D, name: string) => {
  let hit: THREE.Object3D | undefined
  root.traverse((o) => {
    if (!hit && (o as THREE.Bone).isBone && o.name.replace(/^mixamorig\d*:?/, '') === name) hit = o
  })
  return hit
}

/** Rotate `bone` by `angle` about `axisRoot` (an axis in the character's frame). */
function turn(bone: THREE.Object3D | undefined, axisRoot: THREE.Vector3, angle: number) {
  if (!bone || !bone.parent || Math.abs(angle) < 1e-5) return
  _axis.copy(axisRoot).applyQuaternion(_rootQ)
  _q.setFromAxisAngle(_axis, angle)
  bone.parent.getWorldQuaternion(_p)
  bone.quaternion.premultiply(_p).premultiply(_q).premultiply(_p.invert())
  bone.updateMatrixWorld(true)
}

const rand = (a: number, b: number) => a + Math.random() * (b - a)

export class CharacterLife {
  private root: THREE.Object3D
  private meshes: { mesh: THREE.Mesh; index: Map<string, number> }[] = []
  private units = new Set<string>()
  private weights = new Map<string, number>()
  private head?: THREE.Object3D
  private neck?: THREE.Object3D
  private spine2?: THREE.Object3D
  private eyes: { bone: THREE.Object3D; rest: THREE.Quaternion }[] = []
  /** Head's rest rotation relative to the character root. */
  private headRest = new THREE.Quaternion()
  private yaw = 0
  private pitch = 0
  private wander = new THREE.Vector2()
  private wanderTo = new THREE.Vector2()
  private wanderAt = 0
  private saccade = new THREE.Vector2()
  private saccadeAt = 0
  private blinkAt = rand(0.5, 3)
  private blinkT = -1
  private doubleBlink = false
  private talkPhase = Math.random() * 10
  private talkAmt = 0
  private override: { name: Expression; weight: number; until: number } | null = null

  target: GazeTarget = null
  talking = false
  /** 0..1, how strongly the head follows the gaze target (eyes always do). */
  headFollow = 1

  constructor(root: THREE.Object3D) {
    this.root = root
    root.updateMatrixWorld(true)
    root.getWorldQuaternion(_rootQ)
    _rootQi.copy(_rootQ).invert()
    root.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh && m.morphTargetDictionary && m.morphTargetInfluences) {
        const index = new Map(Object.entries(m.morphTargetDictionary))
        index.forEach((_, k) => this.units.add(k))
        this.meshes.push({ mesh: m, index })
      }
    })
    this.head = findBone(root, 'Head')
    this.neck = findBone(root, 'Neck')
    this.spine2 = findBone(root, 'Spine2')
    if (this.head) this.headRest.copy(_rootQi).multiply(this.head.getWorldQuaternion(_q))
    for (const n of ['LeftEye', 'RightEye']) {
      const b = findBone(root, n)
      if (b) this.eyes.push({ bone: b, rest: _rootQi.clone().multiply(b.getWorldQuaternion(_q)) })
    }
  }

  get hasFace() {
    return this.units.has('eyeBlinkLeft')
  }

  aim(target: GazeTarget, headFollow = 1) {
    this.target = target
    this.headFollow = headFollow
  }

  speak(on: boolean) {
    this.talking = on
  }

  expression(name: Expression | null, weight = 1, seconds = Infinity) {
    this.override = name ? { name, weight, until: performance.now() / 1000 + seconds } : null
  }

  update(dt: number, t: number, clip: ClipId | null, camera: THREE.Camera) {
    const root = this.root
    root.updateMatrixWorld(true)
    root.getWorldQuaternion(_rootQ)
    _rootQi.copy(_rootQ).invert()
    const c = clip ?? 'idle'

    // ---- posture: lift the chest a touch out of the clips' slouch ----
    const posture = CLIP_POSTURE[c] ?? 0
    if (posture) turn(this.spine2, AX, -0.07 * posture + Math.sin(t * 1.6 + this.talkPhase) * 0.012)

    // ---- gaze target in the character's frame ----
    const now = performance.now() / 1000
    if (now > this.wanderAt) {
      this.wanderAt = now + rand(1.5, 4.5)
      this.wanderTo.set(rand(-0.35, 0.35), rand(-0.08, 0.12))
    }
    this.wander.lerp(this.wanderTo, 1 - Math.exp(-dt * 1.2))
    if (now > this.saccadeAt) {
      this.saccadeAt = now + rand(0.35, 2.2)
      this.saccade.set(rand(-0.06, 0.06), rand(-0.04, 0.04))
    }

    const headPos = this.head ? this.head.getWorldPosition(_v) : root.getWorldPosition(_v).add(UP)
    let wantYaw = this.wander.x
    let wantPitch = this.wander.y
    const tgt = this.target === 'camera' ? camera.position : this.target
    if (tgt) {
      _d.copy(tgt).sub(headPos).applyQuaternion(_rootQi).normalize()
      wantYaw = Math.atan2(_d.x, _d.z)
      wantPitch = Math.asin(THREE.MathUtils.clamp(_d.y, -1, 1))
    }

    // ---- head: turn towards the target (partly; the eyes do the rest) ----
    if (this.head && this.neck) {
      // Where the head points now (after the clip), in the character frame.
      _q.copy(_rootQi).multiply(this.head.getWorldQuaternion(_q2)).multiply(_q2.copy(this.headRest).invert())
      _f.copy(FWD).applyQuaternion(_q)
      const curYaw = Math.atan2(_f.x, _f.z)
      const curPitch = Math.asin(THREE.MathUtils.clamp(_f.y, -1, 1))
      const aim = CLIP_AIM[c] * this.headFollow
      const dy = THREE.MathUtils.clamp(wrap(wantYaw - curYaw), -1.0, 1.0) * aim * 0.75
      // Clips mostly look down; lift towards level even without a target.
      const dp = THREE.MathUtils.clamp(wantPitch - curPitch, -0.35, 0.55) * aim * 0.8
      const k = 1 - Math.exp(-dt * 5)
      this.yaw += (dy - this.yaw) * k
      this.pitch += (dp - this.pitch) * k
      const nod = this.talkAmt * (Math.sin(t * 5.3 + this.talkPhase) * 0.035 + Math.sin(t * 2.1) * 0.025)
      turn(this.neck, UP, this.yaw * 0.4)
      turn(this.head, UP, this.yaw * 0.6)
      turn(this.neck, AX, -this.pitch * 0.4)
      turn(this.head, AX, -this.pitch * 0.6 + nod)
    }

    // ---- eyes: aim each at the target (clamped), plus saccades ----
    if (this.eyes.length && this.head) {
      _q.copy(_rootQi).multiply(this.head.getWorldQuaternion(_q2)).multiply(_q2.copy(this.headRest).invert())
      _f.copy(FWD).applyQuaternion(_q) // head forward, character frame
      const want = _d.set(Math.sin(wantYaw) * Math.cos(wantPitch), Math.sin(wantPitch), Math.cos(wantYaw) * Math.cos(wantPitch))
      const off = _q2.setFromUnitVectors(_f, want)
      // Clamp the eye rotation to ~28°.
      const ang = 2 * Math.acos(Math.min(1, Math.abs(off.w)))
      if (ang > 0.5) off.slerp(new THREE.Quaternion(), 1 - 0.5 / ang)
      const sacc = new THREE.Quaternion().setFromEuler(new THREE.Euler(-this.saccade.y, this.saccade.x, 0))
      for (const e of this.eyes) {
        // eyeWorld = root · off · headDelta · eyeRest; local = parentWorld⁻¹ · eyeWorld
        const w = _rootQ.clone().multiply(off).multiply(sacc).multiply(_q).multiply(e.rest)
        e.bone.parent!.getWorldQuaternion(_p)
        e.bone.quaternion.copy(_p.invert().multiply(w))
        e.bone.updateMatrixWorld(true)
      }
    }

    // ---- face ----
    if (!this.meshes.length) return
    const ov = this.override && now < this.override.until ? this.override : null
    const mood = ov ? EXPRESSIONS[ov.name] : EXPRESSIONS[CLIP_MOOD[c] ?? 'neutral']
    const moodW = ov ? ov.weight : 1
    // Blinks: faster when scared.
    const scared = (mood.eyeWideLeft ?? 0) > 0.5 || (mood.browInnerUp ?? 0) > 0.6
    if (this.blinkT < 0 && now > this.blinkAt) {
      this.blinkT = 0
      this.doubleBlink = Math.random() < 0.15
    }
    let blink = 0
    if (this.blinkT >= 0) {
      this.blinkT += dt
      const T = 0.16
      blink = this.blinkT < T * 0.4 ? this.blinkT / (T * 0.4) : Math.max(0, 1 - (this.blinkT - T * 0.4) / (T * 0.6))
      if (this.blinkT > T) {
        this.blinkT = -1
        this.blinkAt = now + (this.doubleBlink ? 0.09 : scared ? rand(0.8, 2.2) : rand(2, 5.5))
        this.doubleBlink = false
      }
    }
    // Talking: a cheap, convincing jaw / lip rhythm.
    this.talkAmt += ((this.talking ? 1 : 0) - this.talkAmt) * (1 - Math.exp(-dt * 10))
    const syll = Math.max(0, Math.sin(t * 9.1 + this.talkPhase) * 0.6 + Math.sin(t * 13.7) * 0.4)
    const talkJaw = this.talkAmt * (0.08 + 0.32 * syll)
    const talkRound = this.talkAmt * Math.max(0, Math.sin(t * 3.3 + 1)) * 0.25

    const rate = 1 - Math.exp(-dt * 9)
    for (const u of this.units) {
      let want = (mood[u] ?? 0) * moodW
      if (u === 'jawOpen') want = Math.max(want, talkJaw)
      if (u === 'mouthFunnel') want = Math.max(want, talkRound)
      if (u === 'eyeBlinkLeft' || u === 'eyeBlinkRight') want = Math.max(want, blink)
      const cur = this.weights.get(u) ?? 0
      // Blinks are instant; expressions ease.
      const next = u.startsWith('eyeBlink') && blink > 0 ? want : cur + (want - cur) * rate
      this.weights.set(u, next)
    }
    for (const { mesh, index } of this.meshes) {
      const inf = mesh.morphTargetInfluences!
      index.forEach((i, k) => (inf[i] = this.weights.get(k) ?? 0))
    }
  }
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
