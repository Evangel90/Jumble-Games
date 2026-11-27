import { Suspense, useEffect, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { ContactShadows, Environment, Html, Lightformer, OrbitControls } from '@react-three/drei'
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing'
import { useCharacter, type Expression } from '../scene/characters/useCharacter'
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
const spacing = Number(params.get('dx') ?? 1.1)
const aim = Number(params.get('aim') ?? 1)

function Contestant({ id, x, clip, face, look, talk }: { id: string; x: number; clip: ClipId; face: Expression | null; look: boolean; talk: boolean }) {
  const char = useCharacter(id, clip)
  useEffect(() => char.play(clip, { restart: true }), [clip, char])
  useEffect(() => char.expression(face), [face, char])
  useEffect(() => char.lookAt(look ? 'camera' : null, aim), [look, char])
  useEffect(() => char.setTalking(talk), [talk, char])
  return (
    <group position={[x, 0, 0]}>
      <primitive object={char.scene} />
      {showLabels && (
        <Html position={[0, -0.12, 0.3]} center>
          <div className="name-tag">{NAMES[id] ?? id}</div>
        </Html>
      )}
    </group>
  )
}

const FACES: (Expression | null)[] = [null, 'neutral', 'smile', 'joy', 'cheer', 'relief', 'focus', 'tense', 'fear', 'shock', 'sad', 'smirk']

export function CastPreview() {
  const [clip, setClip] = useState<ClipId>(initialClip)
  const [face, setFace] = useState<Expression | null>((params.get('face') as Expression) || null)
  const [look, setLook] = useState(params.get('look') === '1')
  const [talk, setTalk] = useState(params.get('talk') === '1')
  useEffect(() => {
    ;(window as unknown as { __preview: unknown }).__preview = { setClip, setFace, setLook, setTalk }
  }, [])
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
            <Contestant key={id} id={id} clip={clip} face={face} look={look} talk={talk} x={(i - (ids.length - 1) / 2) * spacing} />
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
        <div className="row">
          {FACES.map((f) => (
            <button key={f ?? 'auto'} className={f === face ? 'chip active' : 'chip'} onClick={() => setFace(f)}>
              {f ?? 'Auto face'}
            </button>
          ))}
          <button className={look ? 'chip active' : 'chip'} onClick={() => setLook(!look)}>
            Look at camera
          </button>
          <button className={talk ? 'chip active' : 'chip'} onClick={() => setTalk(!talk)}>
            Talk
          </button>
        </div>
      </nav>
    </div>
  )
}
