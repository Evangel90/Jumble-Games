import * as THREE from 'three'

/**
 * Jumbler skeleton. Bone names follow Mixamo's convention (after three.js strips
 * the ':' from "mixamorig:Hips"), so Mixamo motion capture can be retargeted onto
 * it with SkeletonUtils.retargetClip.
 *
 * Rest pose is a T-pose with every bone's rest rotation at identity (world aligned):
 * the character faces +Z, its left side is +X, and arms point along ±X. Procedural
 * poses are written as rotations relative to this rest pose.
 */
export const BONE_KEYS = [
  'Hips',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'LeftToeBase',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
  'RightToeBase',
] as const

export type BoneKey = (typeof BONE_KEYS)[number]

export const HIPS_HEIGHT = 0.97

type Def = [BoneKey, BoneKey | null, [number, number, number]]

const DEFS: Def[] = [
  ['Hips', null, [0, HIPS_HEIGHT, 0]],
  ['Spine', 'Hips', [0, 0.1, 0]],
  ['Spine1', 'Spine', [0, 0.12, 0]],
  ['Spine2', 'Spine1', [0, 0.12, 0]],
  ['Neck', 'Spine2', [0, 0.16, 0]],
  ['Head', 'Neck', [0, 0.07, 0]],
  ['LeftShoulder', 'Spine2', [0.06, 0.11, 0]],
  ['LeftArm', 'LeftShoulder', [0.13, 0, 0]],
  ['LeftForeArm', 'LeftArm', [0.26, 0, 0]],
  ['LeftHand', 'LeftForeArm', [0.24, 0, 0]],
  ['RightShoulder', 'Spine2', [-0.06, 0.11, 0]],
  ['RightArm', 'RightShoulder', [-0.13, 0, 0]],
  ['RightForeArm', 'RightArm', [-0.26, 0, 0]],
  ['RightHand', 'RightForeArm', [-0.24, 0, 0]],
  ['LeftUpLeg', 'Hips', [0.1, -0.06, 0]],
  ['LeftLeg', 'LeftUpLeg', [0, -0.42, 0]],
  ['LeftFoot', 'LeftLeg', [0, -0.4, 0]],
  ['LeftToeBase', 'LeftFoot', [0, -0.05, 0.11]],
  ['RightUpLeg', 'Hips', [-0.1, -0.06, 0]],
  ['RightLeg', 'RightUpLeg', [0, -0.42, 0]],
  ['RightFoot', 'RightLeg', [0, -0.4, 0]],
  ['RightToeBase', 'RightFoot', [0, -0.05, 0.11]],
]

export type Bones = Record<BoneKey, THREE.Bone>

export function buildSkeleton(): { root: THREE.Bone; bones: Bones; skeleton: THREE.Skeleton } {
  const bones = {} as Bones
  for (const [key, parent, [x, y, z]] of DEFS) {
    const bone = new THREE.Bone()
    bone.name = `mixamorig${key}`
    bone.position.set(x, y, z)
    bones[key] = bone
    if (parent) bones[parent].add(bone)
  }
  const list = BONE_KEYS.map((k) => bones[k])
  return { root: bones.Hips, bones, skeleton: new THREE.Skeleton(list) }
}
