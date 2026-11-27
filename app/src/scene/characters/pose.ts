import * as THREE from 'three'

/**
 * Procedural pose layers on top of the Mixamo clips (D36: no extra downloads).
 *
 * Every rotation is given in the *character's* frame (+Y up, +Z the way it faces, +X its
 * left) and applied after the AnimationMixer has posed the skeleton for this frame, so the
 * clip keeps playing underneath and nothing accumulates between frames.
 */
export type BoneMap = Partial<Record<BoneName, THREE.Object3D>>
type BoneName =
  | 'Hips'
  | 'Spine'
  | 'Spine1'
  | 'Spine2'
  | 'Neck'
  | 'Head'
  | 'LeftArm'
  | 'LeftForeArm'
  | 'RightArm'
  | 'RightForeArm'
  | 'LeftUpLeg'
  | 'LeftLeg'
  | 'RightUpLeg'
  | 'RightLeg'

const NAMES: BoneName[] = [
  'Hips',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  'LeftArm',
  'LeftForeArm',
  'RightArm',
  'RightForeArm',
  'LeftUpLeg',
  'LeftLeg',
  'RightUpLeg',
  'RightLeg',
]

export function findBones(scene: THREE.Object3D): BoneMap {
  const map: BoneMap = {}
  for (const n of NAMES) {
    const o = scene.getObjectByName(`mixamorig${n}`) ?? scene.getObjectByName(`mixamorig:${n}`)
    if (o) map[n] = o
  }
  return map
}

const X = new THREE.Vector3(1, 0, 0)
const Y = new THREE.Vector3(0, 1, 0)
const Z = new THREE.Vector3(0, 0, 1)
const _axis = new THREE.Vector3()
const _qw = new THREE.Quaternion()
const _p = new THREE.Quaternion()
const _pi = new THREE.Quaternion()
const _root = new THREE.Quaternion()

/** Rotate `bone` by `angle` around `axis` (character frame), keeping its children attached. */
function turn(bone: THREE.Object3D | undefined, axis: THREE.Vector3, angle: number) {
  if (!bone || !bone.parent || Math.abs(angle) < 1e-4) return
  _axis.copy(axis).applyQuaternion(_root)
  _qw.setFromAxisAngle(_axis, angle)
  bone.parent.getWorldQuaternion(_p)
  _pi.copy(_p).invert()
  // local' = P⁻¹ · Qw · P · local
  bone.quaternion.premultiply(_p).premultiply(_qw).premultiply(_pi)
  bone.updateMatrixWorld(true)
}

export interface PoseLayer {
  /** Arms out sideways for balance, 0..1 (1 ≈ horizontal). */
  armsOut?: number
  /** Arms raised forward/overhead, 0..1 (1 ≈ straight up, holding a cable). */
  armsUp?: number
  /** Arm windmill / flail phase offset in radians, scaled by `flail` 0..1. */
  flail?: number
  flailPhase?: number
  /** Knees tucked (thighs forward, shins back), 0..1. */
  tuck?: number
  /** Crouch: lean and bend, 0..1. */
  crouch?: number
  /** Leg kick (alternating), 0..1, with `flailPhase`. */
  kick?: number
  /** Upper-body lean forward (+) / back (−), radians. */
  lean?: number
  /** Upper-body tilt to its left (+) / right (−), radians. */
  tilt?: number
  /** Look down, radians. */
  lookDown?: number
}

export function applyPose(root: THREE.Object3D, b: BoneMap, p: PoseLayer) {
  root.updateMatrixWorld(true)
  root.getWorldQuaternion(_root)
  const crouch = p.crouch ?? 0
  const lean = (p.lean ?? 0) + crouch * 0.45
  turn(b.Spine, X, lean * 0.5)
  turn(b.Spine1, X, lean * 0.3)
  turn(b.Spine2, X, lean * 0.2)
  if (p.tilt) {
    turn(b.Spine, Z, -p.tilt * 0.6)
    turn(b.Spine1, Z, -p.tilt * 0.4)
  }
  if (p.lookDown) turn(b.Head, X, p.lookDown)

  const ph = p.flailPhase ?? 0
  const flail = p.flail ?? 0
  const out = (p.armsOut ?? 0) * 1.25
  const up = (p.armsUp ?? 0) * 2.7
  // Left arm hangs along −Y at +X; rotating about +Z swings it out to the side.
  turn(b.LeftArm, Z, out + flail * 0.9 * Math.sin(ph))
  turn(b.RightArm, Z, -out - flail * 0.9 * Math.sin(ph + 2.1))
  // Rotating about −X swings an arm forward and up.
  turn(b.LeftArm, X, -up - flail * 0.8 * Math.cos(ph * 1.3))
  turn(b.RightArm, X, -up - flail * 0.8 * Math.cos(ph * 1.3 + 1.7))
  if (up > 0.5) {
    turn(b.LeftForeArm, X, -0.3)
    turn(b.RightForeArm, X, -0.3)
  }

  const tuck = Math.max(p.tuck ?? 0, crouch * 0.7)
  const kick = p.kick ?? 0
  turn(b.LeftUpLeg, X, -tuck * 1.3 - kick * 0.7 * Math.sin(ph * 1.6))
  turn(b.RightUpLeg, X, -tuck * 1.3 + kick * 0.7 * Math.sin(ph * 1.6))
  turn(b.LeftLeg, X, tuck * 1.9 + kick * 0.5 * Math.max(0, Math.sin(ph * 1.6)))
  turn(b.RightLeg, X, tuck * 1.9 + kick * 0.5 * Math.max(0, -Math.sin(ph * 1.6)))
}

export { X as AXIS_X, Y as AXIS_Y, Z as AXIS_Z }
