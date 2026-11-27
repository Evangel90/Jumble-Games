import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useCaption } from '../audio/commentary'

/**
 * Makes the host perform on top of whatever clip is playing: he talks with his hands while
 * Max's lines play, turns to the camera to deliver them, follows the action with his head and
 * points at whoever is being revealed. Layered after the animation mixer each frame, in world
 * space, so it doesn't care how each skeleton's bone axes are set up.
 */

const UP = new THREE.Vector3(0, 1, 0)
const tmpA = new THREE.Vector3()
const tmpB = new THREE.Vector3()
const tmpQ = new THREE.Quaternion()
const tmpP = new THREE.Quaternion()
const ID = new THREE.Quaternion()

function bone(root: THREE.Object3D, suffix: string) {
  let found: THREE.Object3D | null = null
  root.traverse((o) => {
    if (!found && (o as THREE.Bone).isBone && o.name.replace(/[:_]/g, '').toLowerCase().endsWith(suffix.toLowerCase())) found = o
  })
  return found as THREE.Object3D | null
}

/** Apply a world-space rotation to a bone (by local premultiply), weighted. */
function rotateWorld(b: THREE.Object3D, q: THREE.Quaternion, w: number) {
  if (!b.parent || w <= 0) return
  b.parent.getWorldQuaternion(tmpP)
  const qw = tmpQ.copy(ID).slerp(q, Math.min(1, w))
  // local' = P^-1 * qw * P * local
  const conj = tmpP.clone().invert()
  b.quaternion.premultiply(conj.multiply(qw).multiply(tmpP))
  b.updateMatrixWorld(true)
}

/** Rotate bone `b` so the direction to its child points along `dir` (world), weighted. */
function aim(b: THREE.Object3D | null, child: THREE.Object3D | null, dir: THREE.Vector3, w: number) {
  if (!b || !child || w <= 0.001) return
  b.updateMatrixWorld(true)
  b.getWorldPosition(tmpA)
  child.getWorldPosition(tmpB)
  const cur = tmpB.sub(tmpA).normalize()
  const q = new THREE.Quaternion().setFromUnitVectors(cur, dir.clone().normalize())
  rotateWorld(b, q, w)
}

export interface HostActingOpts {
  /** The group that turns the body (its parent keeps the base heading). */
  body: React.RefObject<THREE.Group | null>
  /** Where to look when not talking to camera (world). Null = straight ahead. */
  lookAt?: () => THREE.Vector3 | null
  /** Point at this (world) while it returns one. */
  pointAt?: () => THREE.Vector3 | null
  /** Max body turn from the base heading, radians. */
  maxTurn?: number
}

export function useHostActing(scene: THREE.Object3D, opts: HostActingOpts) {
  const camera = useThree((s) => s.camera)
  const bones = useMemo(
    () => ({
      neck: bone(scene, 'Neck'),
      head: bone(scene, 'Head'),
      spine: bone(scene, 'Spine2'),
      rArm: bone(scene, 'RightArm'),
      rFore: bone(scene, 'RightForeArm'),
      rHand: bone(scene, 'RightHand'),
      lArm: bone(scene, 'LeftArm'),
      lFore: bone(scene, 'LeftForeArm'),
      lHand: bone(scene, 'LeftHand'),
    }),
    [scene],
  )
  /** The head's local "face forward" axis, from the bind pose (the model faces +Z). */
  const headFwd = useMemo(() => {
    let skin: THREE.SkinnedMesh | null = null
    scene.traverse((o) => {
      if (!skin && (o as THREE.SkinnedMesh).isSkinnedMesh) skin = o as THREE.SkinnedMesh
    })
    const sk = (skin as THREE.SkinnedMesh | null)?.skeleton
    const i = sk && bones.head ? sk.bones.indexOf(bones.head as THREE.Bone) : -1
    if (!sk || i < 0) return null
    const q = new THREE.Quaternion()
    sk.boneInverses[i].decompose(new THREE.Vector3(), q, new THREE.Vector3())
    return new THREE.Vector3(0, 0, 1).applyQuaternion(q).normalize()
  }, [scene, bones])
  const st = useRef({ talk: 0, point: 0, turn: 0, beat: 0, nextBeat: 0, gest: 0, look: new THREE.Vector3(0, 1.6, 10) })

  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const t = clock.elapsedTime
    const S = st.current
    const body = opts.body.current
    if (!body) return
    const talking = useCaption.getState().caption?.who === 'lead'
    S.talk += ((talking ? 1 : 0) - S.talk) * (1 - Math.exp(-dt * 4))
    const pointTarget = opts.pointAt?.() ?? null
    S.point += ((pointTarget ? 1 : 0) - S.point) * (1 - Math.exp(-dt * 3.5))

    // ---- body turn: to camera while talking, else towards the action -------------------
    const base = body.parent!
    base.updateMatrixWorld()
    const want = talking ? camera.position : (pointTarget ?? opts.lookAt?.() ?? null)
    let turn = 0
    if (want) {
      const local = base.worldToLocal(want.clone())
      turn = Math.atan2(local.x, local.z)
      const max = opts.maxTurn ?? 1.1
      turn = Math.max(-max, Math.min(max, turn)) * (talking ? 0.85 : 0.55)
    }
    S.turn += (turn - S.turn) * (1 - Math.exp(-dt * 2.2))
    body.rotation.y = S.turn
    body.updateMatrixWorld(true)

    // Body axes after the turn.
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(body.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize()
    const side = new THREE.Vector3().crossVectors(UP, fwd) // character's left

    // ---- head: look at the camera / the action -----------------------------------------
    const lookTarget = talking ? camera.position : (pointTarget ?? opts.lookAt?.() ?? null)
    if (lookTarget) S.look.lerp(lookTarget, 1 - Math.exp(-dt * 3))
    if (bones.head && lookTarget && headFwd) {
      // Aim the face itself (not a delta on top of the clip, which may be looking down).
      bones.head.getWorldPosition(tmpB)
      const to = S.look.clone().sub(tmpB)
      let yaw = Math.atan2(to.dot(side), to.dot(fwd))
      let pitch = Math.atan2(to.y, Math.hypot(to.dot(side), to.dot(fwd)))
      yaw = Math.max(-1, Math.min(1, yaw))
      pitch = Math.max(-0.45, Math.min(0.35, pitch)) + S.talk * 0.05 * Math.sin(t * 5.2) * Math.sin(t * 1.3)
      const desired = fwd
        .clone()
        .applyAxisAngle(UP, yaw)
        .multiplyScalar(Math.cos(pitch))
        .addScaledVector(UP, Math.sin(pitch))
        .normalize()
      const face = (b: THREE.Object3D) => headFwd.clone().applyQuaternion(b.getWorldQuaternion(new THREE.Quaternion()))
      // Neck takes some of it, the head the rest.
      if (bones.neck) rotateWorld(bones.neck, new THREE.Quaternion().setFromUnitVectors(face(bones.head), desired), 0.35)
      rotateWorld(bones.head, new THREE.Quaternion().setFromUnitVectors(face(bones.head), desired), talking ? 0.9 : 0.7)
    }

    // ---- talking hands: beats, alternating, never in lockstep ---------------------------
    if (t > S.nextBeat) {
      S.nextBeat = t + 0.45 + Math.random() * 0.7
      S.gest = Math.random()
    }
    const k = S.talk * (1 - S.point)
    if (k > 0.01) {
      const swingR = 0.55 + 0.25 * Math.sin(t * 3.1 + S.gest * 6) + 0.2 * S.gest
      const swingL = 0.4 + 0.2 * Math.sin(t * 2.3 + 1.7)
      const down = new THREE.Vector3(0, -1, 0)
      const upperR = down.clone().multiplyScalar(Math.cos(swingR)).addScaledVector(fwd, Math.sin(swingR)).addScaledVector(side, -0.22)
      const upperL = down.clone().multiplyScalar(Math.cos(swingL)).addScaledVector(fwd, Math.sin(swingL)).addScaledVector(side, 0.22)
      aim(bones.rArm, bones.rFore, upperR, k * 0.85)
      aim(bones.lArm, bones.lFore, upperL, k * 0.7)
      const foreR = fwd.clone().addScaledVector(UP, 0.35 + 0.3 * Math.sin(t * 4.3 + S.gest * 3)).addScaledVector(side, 0.35)
      const foreL = fwd.clone().addScaledVector(UP, 0.25 + 0.2 * Math.sin(t * 3.7)).addScaledVector(side, -0.35)
      aim(bones.rFore, bones.rHand, foreR, k * 0.8)
      aim(bones.lFore, bones.lHand, foreL, k * 0.65)
    }

    // ---- pointing ------------------------------------------------------------------------
    if (pointTarget && S.point > 0.01 && bones.rArm) {
      bones.rArm.getWorldPosition(tmpB)
      const dir = pointTarget.clone().sub(tmpB).normalize()
      aim(bones.rArm, bones.rFore, dir, S.point * 0.9)
      aim(bones.rFore, bones.rHand, dir, S.point * 0.9)
    }
  })
}
