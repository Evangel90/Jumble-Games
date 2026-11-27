import * as THREE from 'three'

/**
 * World-space retargeting of Mixamo clips onto any Mixamo-named skeleton
 * (Mixamo's own characters, or our MakeHuman cast whose rest pose is an A-pose
 * with different bone rolls).
 *
 * 1. Align: rotate each target bone (in world space) so it points the same way as
 *    the matching source bone in the source rest pose. Both rigs now share a T-pose.
 * 2. Per frame: delta = sourceWorld(t) * sourceRestWorld⁻¹, and
 *    targetWorld(t) = delta * alignedTargetRestWorld; convert back to local space.
 * 3. Hips translation is moved by the source's displacement, scaled by hip height.
 */

const PREFIX = /^mixamorig\d*/

/** "mixamorig9:Hips" → "Hips" (three.js strips the ':' on load). */
export function canonicalBoneName(name: string) {
  return name.replace(PREFIX, '').replace(/^:/, '')
}

// Animation-only GLBs have no skin, so their joints load as plain Object3Ds: match by name.
const isJoint = (o: THREE.Object3D) => PREFIX.test(o.name) && !(o as THREE.Mesh).isMesh

function collectBones(root: THREE.Object3D) {
  const map = new Map<string, THREE.Bone>()
  root.traverse((o) => {
    if (isJoint(o)) map.set(canonicalBoneName(o.name), o as THREE.Bone)
  })
  return map
}

/** The first child joint, optionally only one the other rig also has (our eye bones aren't in
 * the Mixamo clips, so they mustn't decide which way the head "points"). */
function firstBoneChild(b: THREE.Object3D, among?: Map<string, THREE.Bone>) {
  return b.children.find((c) => isJoint(c) && (!among || among.has(canonicalBoneName(c.name)))) as THREE.Bone | undefined
}

function worldDir(b: THREE.Bone, child: THREE.Bone) {
  const a = new THREE.Vector3().setFromMatrixPosition(b.matrixWorld)
  const c = new THREE.Vector3().setFromMatrixPosition(child.matrixWorld)
  return c.sub(a).normalize()
}

interface TargetRig {
  bones: Map<string, THREE.Bone>
  /** Bone names in parent-before-child order. */
  order: string[]
  restLocalPos: Map<string, THREE.Vector3>
  alignedWorld: Map<string, THREE.Quaternion>
  rootParentWorld: THREE.Quaternion
  rootParentWorldMatrix: THREE.Matrix4
  hipsHeight: number
}

/**
 * Retargets `clip` (authored on `sourceRoot`) onto `targetRoot`. Both roots must be
 * in their rest pose when this is called. Returns a clip whose tracks use the
 * target's bone names.
 */
export function retargetClip(
  clip: THREE.AnimationClip,
  sourceRoot: THREE.Object3D,
  targetRoot: THREE.Object3D,
  { fps = 30, inPlace = false }: { fps?: number; inPlace?: boolean } = {},
): THREE.AnimationClip {
  sourceRoot.updateMatrixWorld(true)
  targetRoot.updateMatrixWorld(true)

  const src = collectBones(sourceRoot)
  const tgtBones = collectBones(targetRoot)
  const names = [...tgtBones.keys()].filter((n) => src.has(n))

  // Source rest world rotations + directions.
  const srcRestWorld = new Map<string, THREE.Quaternion>()
  const srcRestDir = new Map<string, THREE.Vector3>()
  for (const n of names) {
    const b = src.get(n)!
    srcRestWorld.set(n, b.getWorldQuaternion(new THREE.Quaternion()))
    const child = firstBoneChild(b)
    if (child) srcRestDir.set(n, worldDir(b, child))
  }

  // Target: parent-first order, rest data, aligned rest world rotation.
  const tgtHips = tgtBones.get('Hips')!
  const order: string[] = []
  tgtHips.traverse((o) => {
    const n = canonicalBoneName(o.name)
    if (isJoint(o) && names.includes(n)) order.push(n)
  })
  const rig: TargetRig = {
    bones: tgtBones,
    order,
    restLocalPos: new Map(),
    alignedWorld: new Map(),
    rootParentWorld: tgtHips.parent!.getWorldQuaternion(new THREE.Quaternion()),
    rootParentWorldMatrix: tgtHips.parent!.matrixWorld.clone(),
    hipsHeight: new THREE.Vector3().setFromMatrixPosition(tgtHips.matrixWorld).y,
  }
  for (const n of order) {
    const b = tgtBones.get(n)!
    rig.restLocalPos.set(n, b.position.clone())
    const restWorld = b.getWorldQuaternion(new THREE.Quaternion())
    const child = firstBoneChild(b, src)
    const sDir = srcRestDir.get(n)
    let align = new THREE.Quaternion()
    if (child && sDir) {
      align = new THREE.Quaternion().setFromUnitVectors(worldDir(b, child), sDir)
    } else {
      // Leaf bone: inherit the parent's alignment.
      const parentName = canonicalBoneName(b.parent?.name ?? '')
      const parentAligned = rig.alignedWorld.get(parentName)
      const parentRest = b.parent ? b.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion()
      if (parentAligned) align = parentAligned.clone().multiply(parentRest.invert())
    }
    rig.alignedWorld.set(n, align.multiply(restWorld))
  }

  // Source hips rest height (world) for scaling translation.
  const srcHips = src.get('Hips')!
  const srcHipsRest = new THREE.Vector3().setFromMatrixPosition(srcHips.matrixWorld)
  const scale = rig.hipsHeight / Math.max(srcHipsRest.y, 1e-6)

  // Sample the source clip. The source scene is shared (loader cache), so remember
  // its rest transforms and put them back afterwards.
  const saved: [THREE.Object3D, THREE.Vector3, THREE.Quaternion, THREE.Vector3][] = []
  sourceRoot.traverse((o) => saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]))
  const mixer = new THREE.AnimationMixer(sourceRoot)
  const action = mixer.clipAction(clip)
  action.play()

  const frames = Math.max(2, Math.round(clip.duration * fps) + 1)
  const times = new Float32Array(frames)
  const quatValues = new Map(order.map((n) => [n, new Float32Array(frames * 4)]))
  const hipsPos = new Float32Array(frames * 3)

  const tgtWorld = new Map<string, THREE.Quaternion>()
  const tmp = new THREE.Quaternion()
  const tmpV = new THREE.Vector3()
  const invRootParent = rig.rootParentWorldMatrix.clone().invert()

  for (let f = 0; f < frames; f++) {
    const t = Math.min((f / fps), clip.duration)
    times[f] = t
    mixer.setTime(t)
    sourceRoot.updateMatrixWorld(true)

    for (const n of order) {
      const sb = src.get(n)!
      const delta = sb.getWorldQuaternion(tmp).clone().multiply(srcRestWorld.get(n)!.clone().invert())
      const world = delta.multiply(rig.alignedWorld.get(n)!)
      tgtWorld.set(n, world)

      const b = tgtBones.get(n)!
      const parentName = canonicalBoneName(b.parent?.name ?? '')
      const parentWorld = n === 'Hips' ? rig.rootParentWorld : tgtWorld.get(parentName) ?? rig.rootParentWorld
      const local = parentWorld.clone().invert().multiply(world)
      quatValues.get(n)!.set([local.x, local.y, local.z, local.w], f * 4)
    }

    // Hips: rest world position + scaled source displacement, back into parent space.
    const disp = tmpV.setFromMatrixPosition(srcHips.matrixWorld).sub(srcHipsRest).multiplyScalar(scale)
    if (inPlace) disp.x = disp.z = 0
    const restWorldPos = rig.restLocalPos.get('Hips')!.clone().applyMatrix4(rig.rootParentWorldMatrix)
    const local = restWorldPos.add(disp).applyMatrix4(invRootParent)
    hipsPos.set([local.x, local.y, local.z], f * 3)
  }
  mixer.stopAllAction()
  mixer.uncacheRoot(sourceRoot)
  for (const [o, p, q, sc] of saved) {
    o.position.copy(p)
    o.quaternion.copy(q)
    o.scale.copy(sc)
  }
  sourceRoot.updateMatrixWorld(true)

  const tracks: THREE.KeyframeTrack[] = order.map(
    (n) => new THREE.QuaternionKeyframeTrack(`${tgtBones.get(n)!.name}.quaternion`, times, quatValues.get(n)!),
  )
  tracks.push(new THREE.VectorKeyframeTrack(`${tgtHips.name}.position`, times, hipsPos))
  return new THREE.AnimationClip(clip.name, clip.duration, tracks)
}
