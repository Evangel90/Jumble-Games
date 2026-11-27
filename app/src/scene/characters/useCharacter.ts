import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { retargetClip } from './retarget'
import { CharacterLife, type Expression, type GazeTarget } from './life'
import { upgradeCharacter } from './materials'

export type { Expression, GazeTarget } from './life'

/** Mixamo clips converted by tools/characters/convert_fbx.py. */
export const CLIPS = ['idle', 'nervous', 'walk', 'fall', 'victory', 'defeated', 'climb', 'sit', 'button'] as const
export type ClipId = (typeof CLIPS)[number]

const CLIP_URLS = CLIPS.map((c) => `/animations/${c}.glb`)
/** Clips that play once and hold their last frame. */
const ONE_SHOT: ReadonlySet<ClipId> = new Set(['victory', 'defeated', 'button'])
/** Clips whose root motion we strip (the character controller moves the body instead). */
const IN_PLACE: ReadonlySet<ClipId> = new Set(['walk', 'climb', 'fall'])

export function preloadCharacters(ids: string[]) {
  for (const id of ids) useGLTF.preload(`/characters/${id}.glb`)
  for (const url of CLIP_URLS) useGLTF.preload(url)
}

export interface CharacterHandle {
  scene: THREE.Group
  /** Cross-fade to a clip. Re-requesting the current clip is a no-op unless `restart`. */
  play: (clip: ClipId, opts?: { fade?: number; restart?: boolean; timeScale?: number }) => void
  current: () => ClipId | null
  /**
   * Facial expression. `null` returns to the clip's own mood (victory → cheer, defeated → sad,
   * nervous → tense, fall → shock, otherwise neutral). Optional weight 0..1 and duration.
   */
  expression: (name: Expression | null, weight?: number, seconds?: number) => void
  /** Where the eyes (and partly the head) look: a world point, 'camera', or null (ahead, wandering). */
  lookAt: (target: GazeTarget, headFollow?: number) => void
  /** Mouth and head move as if speaking while true (the host while a line plays). */
  setTalking: (on: boolean) => void
  /** True if this character has face morphs and eye bones (the MakeHuman cast). */
  hasFace: boolean
}

/**
 * Loads a character GLB, clones it (SkeletonUtils so skinning survives), retargets every
 * Mixamo clip onto its skeleton and returns a tiny clip player.
 */
export function useCharacter(id: string, initial: ClipId = 'idle'): CharacterHandle {
  const gltf = useGLTF(`/characters/${id}.glb`)
  const clipGltfs = useGLTF(CLIP_URLS)

  const scene = useMemo(() => {
    const s = cloneSkinned(gltf.scene) as THREE.Group
    upgradeCharacter(s)
    s.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) {
        m.castShadow = true
        m.receiveShadow = true
        m.frustumCulled = false
      }
    })
    return s
  }, [gltf])

  const { mixer, actions } = useMemo(() => {
    const m = new THREE.AnimationMixer(scene)
    const a = new Map<ClipId, THREE.AnimationAction>()
    CLIPS.forEach((c, i) => {
      const src = clipGltfs[i]
      const clip = retargetClip(src.animations[0], src.scene, scene, { inPlace: IN_PLACE.has(c) })
      const action = m.clipAction(clip)
      if (ONE_SHOT.has(c)) {
        action.setLoop(THREE.LoopOnce, 1)
        action.clampWhenFinished = true
      }
      a.set(c, action)
    })
    return { mixer: m, actions: a }
  }, [scene, clipGltfs])

  const currentRef = useRef<ClipId | null>(null)
  // Built while the skeleton is still in its rest pose (before the first mixer update).
  const life = useMemo(() => new CharacterLife(scene), [scene])
  const camera = useThree((s) => s.camera)

  const handle = useMemo<CharacterHandle>(
    () => ({
      scene,
      current: () => currentRef.current,
      expression: (name, weight, seconds) => life.expression(name, weight, seconds),
      lookAt: (target, headFollow = 1) => life.aim(target, headFollow),
      setTalking: (on) => life.speak(on),
      hasFace: life.hasFace,
      play(clip, { fade = 0.35, restart = false, timeScale = 1 } = {}) {
        const next = actions.get(clip)!
        next.timeScale = timeScale
        if (currentRef.current === clip && !restart) return
        const prev = currentRef.current ? actions.get(currentRef.current) : undefined
        next.reset().setEffectiveWeight(1).fadeIn(fade).play()
        if (prev && prev !== next) prev.fadeOut(fade)
        currentRef.current = clip
      },
    }),
    [scene, actions, life],
  )

  useEffect(() => {
    // Random phase so a line-up doesn't move in lockstep.
    handle.play(initial, { fade: 0, restart: true })
    const a = actions.get(initial)!
    a.time = Math.random() * a.getClip().duration
    return () => {
      mixer.stopAllAction()
      currentRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle])

  useFrame(({ clock }, dt) => {
    mixer.update(Math.min(dt, 0.1))
    life.update(Math.min(dt, 0.1), clock.elapsedTime, currentRef.current, camera)
  })
  return handle
}
