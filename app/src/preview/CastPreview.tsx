import { Suspense, useEffect, useMemo, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { ContactShadows, Environment, Html, Lightformer, OrbitControls, useGLTF } from '@react-three/drei'
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { retargetClip } from '../scene/characters/retarget'
import './preview.css'

const CLIPS = [
  { id: 'idle', label: 'Idle' },
  { id: 'nervous', label: 'Nervous' },
  { id: 'walk', label: 'Walk' },
  { id: 'fall', label: 'Fall' },
  { id: 'victory', label: 'Victory' },
  { id: 'defeated', label: 'Defeated' },
  { id: 'climb', label: 'Climb' },
  { id: 'sit', label: 'Sit' },
  { id: 'button', label: 'Button' },
] as const
type ClipId = (typeof CLIPS)[number]['id']

const NAMES: Record<string, string> = {
  mixamo_ch06: 'Yours (Mixamo)',
  dami: 'Dami',
  rosa: 'Rosa',
  kenji: 'Kenji',
  aisha: 'Aisha',
  bjorn: 'Bjorn',
  priya: 'Priya',
  marcus: 'Marcus',
  lena: 'Lena',
}

const params = new URLSearchParams(window.location.search)
const ids = (params.get('ids') ?? 'mixamo_ch06,dami,aisha,bjorn,lena').split(',')
const camZ = Number(params.get('z') ?? 6)
const camY = Number(params.get('y') ?? 1.45)
const targetY = Number(params.get('ty') ?? 1.0)
const initialClip = (CLIPS.find((c) => c.id === params.get('clip'))?.id ?? 'idle') as ClipId
const showLabels = params.get('labels') !== '0'
const CLIP_URLS = CLIPS.map((c) => `/animations/${c.id}.glb`)

function Contestant({ id, x, clip }: { id: string; x: number; clip: ClipId }) {
  const gltf = useGLTF(`/characters/${id}.glb`)
  const clipGltfs = useGLTF(CLIP_URLS)

  // SkeletonUtils.clone rebinds skinned meshes to the cloned bones (Object3D.clone does not).
  const scene = useMemo(() => {
    const s = cloneSkinned(gltf.scene)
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

  // Retarget every clip onto this body while it is still in its rest pose.
  const { mixer, actions } = useMemo(() => {
    const m = new THREE.AnimationMixer(scene)
    const a = new Map<ClipId, THREE.AnimationAction>()
    CLIPS.forEach((c, i) => {
      const src = clipGltfs[i]
      a.set(c.id, m.clipAction(retargetClip(src.animations[0], src.scene, scene)))
    })
    return { mixer: m, actions: a }
  }, [scene, clipGltfs])

  useEffect(() => {
    const next = actions.get(clip)!
    next.reset().fadeIn(0.35).play()
    return () => {
      next.fadeOut(0.35)
    }
  }, [clip, actions])

  useFrame((_, dt) => mixer.update(Math.min(dt, 0.1)))

  return (
    <group position={[x, 0, 0]}>
      <primitive object={scene} />
      {showLabels && (
        <Html position={[0, -0.12, 0.3]} center>
          <div className="name-tag">{NAMES[id] ?? id}</div>
        </Html>
      )}
    </group>
  )
}

export function CastPreview() {
  const [clip, setClip] = useState<ClipId>(initialClip)
  return (
    <div className="preview">
      <Canvas shadows dpr={[1, 2]} camera={{ position: [0, camY, camZ], fov: 30 }}>
        <color attach="background" args={['#07080c']} />
        <hemisphereLight args={['#9fb0ff', '#1a0f14', 0.5]} />
        <spotLight
          position={[2, 6, 4]}
          angle={0.6}
          penumbra={0.7}
          intensity={180}
          castShadow
          shadow-bias={-0.0004}
          shadow-normalBias={0.03}
          shadow-mapSize={[2048, 2048]}
          color="#fff3e8"
        />
        <spotLight position={[-4, 3, -3]} angle={0.7} penumbra={1} intensity={80} color="#38e1ff" />
        <spotLight position={[4, 3, -3]} angle={0.7} penumbra={1} intensity={80} color="#ff3d8b" />
        <Environment resolution={256} frames={1}>
          <Lightformer form="rect" intensity={1.5} position={[0, 4, 5]} scale={[8, 3, 1]} />
          <Lightformer form="rect" intensity={1} color="#38e1ff" position={[-6, 2, 0]} rotation-y={Math.PI / 2} scale={[6, 2, 1]} />
          <Lightformer form="rect" intensity={1} color="#ff3d8b" position={[6, 2, 0]} rotation-y={-Math.PI / 2} scale={[6, 2, 1]} />
        </Environment>
        <Suspense fallback={null}>
          {ids.map((id, i) => (
            <Contestant key={id} id={id} clip={clip} x={(i - (ids.length - 1) / 2) * 1.1} />
          ))}
        </Suspense>
        <mesh rotation-x={-Math.PI / 2} receiveShadow>
          <circleGeometry args={[10, 64]} />
          <meshStandardMaterial color="#0d0f15" roughness={0.6} />
        </mesh>
        <ContactShadows opacity={0.6} scale={12} blur={2.4} far={2} />
        <OrbitControls target={[0, targetY, 0]} />
        <EffectComposer>
          <Bloom mipmapBlur intensity={0.6} luminanceThreshold={1} />
          <Vignette offset={0.25} darkness={0.8} />
        </EffectComposer>
      </Canvas>

      <header className="brand">
        <div className="brand-mark">JUMBLE GAMES</div>
        <div className="brand-sub">Cast check · Mixamo vs MakeHuman</div>
      </header>

      <nav className="panel">
        <div className="row">
          {CLIPS.map((c) => (
            <button key={c.id} className={c.id === clip ? 'chip active' : 'chip'} onClick={() => setClip(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  )
}
