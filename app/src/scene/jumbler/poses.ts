import type { BoneKey } from './skeleton'
import type { Expression } from './face'

/**
 * Procedural body states. These are the fallback animation set (and the preview
 * set until Mixamo clips are retargeted). Each pose returns target Euler rotations
 * relative to the T-pose rest, plus a hips height offset; the rig damps toward them,
 * which gives smooth crossfades between states for free.
 */
export type BodyState =
  | 'idle'
  | 'nervous'
  | 'walk'
  | 'locked'
  | 'falling'
  | 'safe'
  | 'eliminated'
  | 'winner'
  | 'reconnecting'

export const FACE_FOR_STATE: Record<BodyState, Expression> = {
  idle: 'idle',
  nervous: 'nervous',
  walk: 'idle',
  locked: 'encrypted',
  falling: 'falling',
  safe: 'safe',
  eliminated: 'eliminated',
  winner: 'winner',
  reconnecting: 'reconnecting',
}

export type Rot = [number, number, number]
export interface Pose {
  rot: Partial<Record<BoneKey, Rot>>
  hipsY: number
  /** How quickly the rig chases this pose (higher = snappier). */
  stiffness: number
}

const s = Math.sin
const c = Math.cos
const HANG = 1.22

/** Arms hanging at the sides with a relaxed elbow. Swing is about the shoulder's X. */
function arms(
  hang = HANG,
  swingL = 0,
  swingR = 0,
  elbowL = 0.25,
  elbowR = 0.25,
): Partial<Record<BoneKey, Rot>> {
  return {
    LeftArm: [swingL, 0, -hang],
    RightArm: [swingR, 0, hang],
    LeftForeArm: [0, -elbowL, 0],
    RightForeArm: [0, elbowR, 0],
  }
}

export function pose(state: BodyState, t: number): Pose {
  switch (state) {
    case 'idle': {
      const b = s(t * 1.6)
      return {
        rot: {
          ...arms(HANG - 0.03 * b, 0.04, 0.04),
          Spine1: [0.03 * b, 0, 0],
          Spine2: [0.02 * s(t * 1.6 + 0.5), 0.04 * s(t * 0.3), 0],
          Head: [0.03 * s(t * 0.5), 0.18 * s(t * 0.35), 0.03 * s(t * 0.27)],
          Hips: [0, 0, 0.015 * s(t * 0.6)],
        },
        hipsY: 0.005 * b,
        stiffness: 6,
      }
    }
    case 'nervous': {
      const dart = s(t * 2.3) * 0.35 + s(t * 5.1) * 0.1
      const fidget = 0.15 * s(t * 7)
      return {
        rot: {
          ...arms(HANG - 0.3, -0.45, -0.45, 1.25 + fidget, 1.25 - fidget),
          LeftShoulder: [0, 0, 0.12],
          RightShoulder: [0, 0, -0.12],
          Spine1: [0.07 + 0.03 * s(t * 3), 0, 0],
          Spine2: [0.04, 0.05 * s(t * 1.1), 0],
          Neck: [0.05, 0, 0],
          Head: [-0.02, dart, 0.04 * s(t * 1.7)],
          Hips: [0, 0.05 * s(t * 0.9), 0.04 * s(t * 1.2)],
          LeftUpLeg: [-0.12, 0, 0],
          RightUpLeg: [-0.12, 0, 0],
          LeftLeg: [0.22, 0, 0],
          RightLeg: [0.22, 0, 0],
          LeftFoot: [-0.1, 0, 0],
          RightFoot: [-0.1, 0, 0],
        },
        hipsY: -0.025 + 0.008 * s(t * 3),
        stiffness: 9,
      }
    }
    case 'walk': {
      const p = t * 7
      return {
        rot: {
          ...arms(HANG, 0.42 * s(p), -0.42 * s(p), 0.4, 0.4),
          Hips: [0, -0.1 * s(p), 0],
          Spine2: [0.04, 0.12 * s(p), 0],
          Head: [0, -0.04 * s(p), 0],
          LeftUpLeg: [-0.5 * s(p), 0, 0],
          RightUpLeg: [0.5 * s(p), 0, 0],
          LeftLeg: [0.75 * Math.max(0, c(p)), 0, 0],
          RightLeg: [0.75 * Math.max(0, -c(p)), 0, 0],
          LeftFoot: [-0.2 * Math.max(0, c(p)), 0, 0],
          RightFoot: [-0.2 * Math.max(0, -c(p)), 0, 0],
        },
        hipsY: 0.025 * c(2 * p) - 0.015,
        stiffness: 14,
      }
    }
    case 'locked': {
      const tremble = 0.012 * s(t * 23)
      return {
        rot: {
          ...arms(1.36 + tremble, 0, 0, 0.08, 0.08),
          LeftShoulder: [0, 0, 0.08],
          RightShoulder: [0, 0, -0.08],
          Spine1: [0.02, 0, 0],
          Head: [0.08 + tremble, 0, 0],
        },
        hipsY: -0.005,
        stiffness: 8,
      }
    }
    case 'falling': {
      return {
        rot: {
          LeftArm: [0.35 * s(t * 9), 0, 0.55 + 0.45 * s(t * 11)],
          RightArm: [0.35 * s(t * 8 + 1), 0, -0.55 - 0.45 * s(t * 10 + 2)],
          LeftForeArm: [0, -0.6 - 0.5 * s(t * 13), 0],
          RightForeArm: [0, 0.6 + 0.5 * s(t * 12), 0],
          Spine: [-0.18, 0, 0],
          Spine1: [-0.1, 0, 0.05 * s(t * 6)],
          Neck: [-0.15, 0, 0],
          Head: [-0.25, 0.2 * s(t * 7), 0],
          LeftUpLeg: [-0.6 * s(t * 10), 0, 0.15],
          RightUpLeg: [0.6 * s(t * 10), 0, -0.15],
          LeftLeg: [0.9 * Math.abs(s(t * 10)), 0, 0],
          RightLeg: [0.9 * Math.abs(c(t * 10)), 0, 0],
        },
        hipsY: 0.02 * s(t * 20),
        stiffness: 16,
      }
    }
    case 'safe': {
      const b = s(t * 1.3)
      return {
        rot: {
          ...arms(HANG - 0.32, -0.1, -0.1, 0.35, 0.35),
          Spine2: [-0.12, 0, 0],
          Spine1: [-0.05 + 0.03 * b, 0, 0],
          Neck: [-0.1, 0, 0],
          Head: [-0.15, 0.1 * s(t * 0.6), 0],
        },
        hipsY: 0.01 * b,
        stiffness: 7,
      }
    }
    case 'eliminated': {
      const sway = s(t * 0.8)
      return {
        rot: {
          ...arms(1.42, -0.55, -0.55, 0.1, 0.1),
          Spine: [0.16, 0, 0],
          Spine1: [0.14, 0, 0.02 * sway],
          Spine2: [0.1, 0, 0],
          Neck: [0.1, 0, 0],
          Head: [0.05, 0.06 * sway, 0.04],
          LeftUpLeg: [-0.38, 0, 0],
          RightUpLeg: [-0.38, 0, 0],
          LeftLeg: [0.6, 0, 0],
          RightLeg: [0.6, 0, 0],
          LeftFoot: [-0.22, 0, 0],
          RightFoot: [-0.22, 0, 0],
        },
        hipsY: -0.075,
        stiffness: 4,
      }
    }
    case 'winner': {
      const jump = Math.max(0, s(t * 6))
      const pump = 0.18 * s(t * 12)
      return {
        rot: {
          LeftArm: [0, 0, 0.95 + pump],
          RightArm: [0, 0, -0.95 - pump],
          LeftForeArm: [0, 0, 0.35],
          RightForeArm: [0, 0, -0.35],
          Spine2: [-0.12, 0, 0],
          Neck: [-0.1, 0, 0],
          Head: [-0.2, 0, 0],
          LeftUpLeg: [-0.35 * jump, 0, 0],
          RightUpLeg: [-0.35 * jump, 0, 0],
          LeftLeg: [0.7 * jump, 0, 0],
          RightLeg: [0.7 * jump, 0, 0],
        },
        hipsY: 0.16 * jump,
        stiffness: 18,
      }
    }
    case 'reconnecting': {
      const glitch = Math.floor(t * 1.5) % 3 === 0 ? 0.04 * s(t * 60) : 0
      return {
        rot: {
          ...arms(HANG, 0, 0),
          Head: [0.05, 0, 0.2 + glitch],
          Spine1: [0.02, 0, 0],
        },
        hipsY: 0,
        stiffness: 5,
      }
    }
  }
}
