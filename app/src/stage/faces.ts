import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { CharacterHandle } from '../scene/characters/useCharacter'
import type { Expression, GazeTarget } from '../scene/characters/life'
import { ME, useRound } from './trapdoor/round'
import { usePath } from './path/path'
import { IMPACT_AT, opponentOf, useDuel } from './duel/duel'

/**
 * What each contestant's face and eyes are doing, per game, derived from the public show
 * state. The character layer (life.ts) animates the transitions; this only says what to show.
 * Clips already carry a mood (fall → shock, defeated → sad); `null` hands control back to them.
 */
export interface Face {
  expr: Expression | null
  weight?: number
  look?: GazeTarget
  head?: number
}

const NONE: Face = { expr: null, look: null }
const now = () => performance.now() / 1000

const FLOOR = new THREE.Vector3(0, 0, 0)
export function floorFace(seat: number): Face {
  const st = useRound.getState()
  if (!st.alive[seat] && st.phase !== 'reveal' && st.phase !== 'rescue') return NONE
  switch (st.phase) {
    case 'intro':
      return { expr: 'smile', weight: 0.7, look: 'camera', head: 0.3 }
    case 'choosing':
      return st.inRound[seat] ? { expr: 'focus', weight: 0.6, look: FLOOR, head: 0.5 } : NONE
    case 'stepping':
    case 'blackout':
      if (!st.inRound[seat]) return NONE
      return seat === ME && st.phase === 'blackout' ? { expr: 'tense', weight: 0.9, look: 'camera', head: 0.4 } : { expr: 'tense', weight: 0.75, look: null }
    case 'reveal': {
      if (!st.inRound[seat]) return NONE
      const i = st.revealOrder.indexOf(seat)
      if (i < 0 || i >= st.revealed) return { expr: 'fear', weight: 0.7, look: null }
      if (st.survived[seat]) return { expr: now() - st.revealedAt < 3 && st.revealOrder[st.revealed - 1] === seat ? 'relief' : 'joy', weight: 0.85, look: null }
      return st.hold ? { expr: 'fear', weight: 1, look: null } : NONE
    }
    case 'rescue':
      if (st.rescued.includes(seat)) return { expr: 'joy', weight: 1, look: 'camera', head: 0.3 }
      return st.inRound[seat] && !st.survived[seat] ? { expr: 'fear', weight: 0.9, look: null } : { expr: 'smile', weight: 0.5, look: null }
    case 'results':
      return st.alive[seat] ? { expr: 'joy', weight: 0.8, look: 'camera', head: 0.25 } : NONE
    default:
      return NONE
  }
}

export function pathFace(seat: number): Face {
  const st = usePath.getState()
  if (!st.runners.includes(seat)) return NONE
  switch (st.phase) {
    case 'intro':
      return { expr: 'smile', weight: 0.6, look: 'camera', head: 0.3 }
    case 'choosing':
      return { expr: 'focus', weight: 0.6, look: null }
    case 'stepping':
    case 'checking':
      return { expr: 'fear', weight: 0.8, look: null }
    case 'reveal': {
      const i = st.revealOrder.indexOf(seat)
      if (i < 0 || i >= st.revealed) return { expr: 'tense', weight: 0.8, look: null }
      return st.advanced[seat] ? { expr: 'joy', weight: 0.9, look: null } : { expr: 'shock', weight: 0.9, look: null }
    }
    case 'results':
      return st.advancing?.includes(seat) ? { expr: 'cheer', weight: 0.9, look: 'camera', head: 0.3 } : st.acrossIn[seat] ? { expr: 'joy', weight: 0.8 } : { expr: 'sad', weight: 0.5 }
    default:
      return NONE
  }
}

/** Finalists watch each other across the table. */
export function duelFace(seat: number, opponentHead: THREE.Vector3 | null): Face {
  const st = useDuel.getState()
  if (!st.finalists.includes(seat)) return NONE
  const eye: GazeTarget = opponentHead
  switch (st.phase) {
    case 'intro':
      return { expr: 'smirk', weight: 0.6, look: eye, head: 0.6 }
    case 'choosing':
      return { expr: 'focus', weight: 0.7, look: st.locked[seat] ? eye : null, head: 0.5 }
    case 'stepping':
    case 'checking':
      return { expr: 'tense', weight: 0.85, look: eye, head: 0.5 }
    case 'reveal': {
      const v = st.verdict
      if (!v || now() - st.revealAt < IMPACT_AT) return { expr: 'tense', weight: 0.9, look: eye, head: 0.5 }
      if (v.hit[seat]) return { expr: 'sad', weight: 0.85, look: null }
      return v.hit[opponentOf(st, seat)] ? { expr: 'joy', weight: 0.85, look: eye, head: 0.4 } : { expr: 'focus', weight: 0.6, look: eye, head: 0.4 }
    }
    case 'results':
      if (st.champion === null) return { expr: 'focus', weight: 0.5, look: eye, head: 0.4 }
      return st.champion === seat ? { expr: 'cheer', weight: 1, look: 'camera', head: 0.3 } : { expr: 'sad', weight: 0.8, look: null }
    default:
      return NONE
  }
}

/** Apply a Face to a character, calling the character API only when something changes. */
export function useFace(char: CharacterHandle, face: () => Face) {
  const last = useRef('')
  useFrame(() => {
    const f = face()
    const look = f.look instanceof THREE.Vector3 ? `${f.look.x.toFixed(1)},${f.look.y.toFixed(1)},${f.look.z.toFixed(1)}` : String(f.look ?? '')
    const key = `${f.expr}|${f.weight ?? 1}|${look}|${f.head ?? 1}`
    if (key === last.current) return
    last.current = key
    char.expression(f.expr, f.weight ?? 1)
    char.lookAt(f.look ?? null, f.head ?? 1)
  })
}
