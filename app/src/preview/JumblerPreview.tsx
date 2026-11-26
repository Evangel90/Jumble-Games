import { Suspense, useEffect, useMemo, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { Environment, Lightformer, MeshReflectorMaterial, OrbitControls } from '@react-three/drei'
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing'
import { Jumbler } from '../scene/jumbler/Jumbler'
import { SEATS } from '../scene/jumbler/seats'
import type { BodyState } from '../scene/jumbler/poses'
import './preview.css'

const STATES: { id: BodyState; label: string; hint: string }[] = [
  { id: 'idle', label: 'Idle', hint: 'Waiting in the lobby' },
  { id: 'walk', label: 'Walk', hint: 'Walking to a tile' },
  { id: 'nervous', label: 'Nervous', hint: 'Deadline approaching' },
  { id: 'locked', label: 'Encrypted', hint: 'Move locked, state hidden on-chain' },
  { id: 'falling', label: 'Falling', hint: 'Trapdoor opened' },
  { id: 'safe', label: 'Safe', hint: 'Survived the reveal' },
  { id: 'eliminated', label: 'Eliminated', hint: 'Out of the tournament' },
  { id: 'winner', label: 'Winner', hint: 'Champion of the Jumble Dome' },
  { id: 'reconnecting', label: 'Reconnecting', hint: 'Player refreshed or lost signal' },
]

const LINEUP_CYCLE: BodyState[] = ['idle', 'nervous', 'locked', 'safe', 'idle', 'winner', 'walk', 'nervous']

function Stage({ low }: { low: boolean }) {
  return (
    <group>
      {/* Glossy stage disc. */}
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[6, 64]} />
        {low ? (
          <meshStandardMaterial color="#0d0f15" roughness={0.6} />
        ) : (
          <MeshReflectorMaterial
            color="#0b0d13"
            roughness={0.55}
            metalness={0.4}
            mirror={0.5}
            blur={[400, 120]}
            resolution={512}
            mixBlur={1}
            mixStrength={6}
            depthScale={0.8}
            minDepthThreshold={0.4}
            maxDepthThreshold={1.2}
          />
        )}
      </mesh>
      {/* Neon ring around the spot where contestants stand. */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.005}>
        <ringGeometry args={[1.55, 1.6, 96]} />
        <meshBasicMaterial color="#ff3d8b" toneMapped={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.005}>
        <ringGeometry args={[5.9, 6, 128]} />
        <meshBasicMaterial color="#38e1ff" toneMapped={false} />
      </mesh>
      {/* Distant LED pillars to suggest the stadium. */}
      {Array.from({ length: 14 }, (_, i) => {
        const a = (i / 14) * Math.PI * 2
        const r = 11
        const hue = i % 2 === 0 ? '#ff3d8b' : '#38e1ff'
        return (
          <mesh key={i} position={[Math.cos(a) * r, 3, Math.sin(a) * r]} rotation-y={-a + Math.PI / 2}>
            <boxGeometry args={[0.25, 6, 0.25]} />
            <meshBasicMaterial color={hue} toneMapped={false} />
          </mesh>
        )
      })}
    </group>
  )
}

function Lights({ low }: { low: boolean }) {
  return (
    <>
      <hemisphereLight args={['#6b7cff', '#120a18', 0.35]} />
      <spotLight
        position={[2.5, 7, 4]}
        angle={0.42}
        penumbra={0.7}
        intensity={180}
        castShadow={!low}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0002}
        color="#fff4e6"
      />
      <spotLight position={[-5, 3, -4]} angle={0.6} penumbra={1} intensity={90} color="#38e1ff" />
      <spotLight position={[5, 2.5, -4]} angle={0.6} penumbra={1} intensity={90} color="#ff3d8b" />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={2} position={[0, 5, 5]} scale={[8, 2, 1]} />
        <Lightformer form="rect" intensity={1.5} color="#38e1ff" position={[-6, 2, 0]} rotation-y={Math.PI / 2} scale={[6, 1, 1]} />
        <Lightformer form="rect" intensity={1.5} color="#ff3d8b" position={[6, 2, 0]} rotation-y={-Math.PI / 2} scale={[6, 1, 1]} />
      </Environment>
    </>
  )
}

// Optional URL parameters (handy for sharing a look): ?state=winner&seat=3&lineup=1
const params = new URLSearchParams(window.location.search)
const initialState = STATES.find((s) => s.id === params.get('state'))?.id ?? 'idle'
const initialSeat = Math.min(Math.max(Number(params.get('seat') ?? 0) || 0, 0), SEATS.length - 1)

export function JumblerPreview() {
  const [state, setState] = useState<BodyState>(initialState)
  const [seat, setSeat] = useState(initialSeat)
  const [lineup, setLineup] = useState(params.get('lineup') === '1')
  const [spin, setSpin] = useState(false)
  const [low, setLow] = useState(false)
  const [tick, setTick] = useState(0)

  // In line-up mode, shuffle everyone's state every few seconds.
  useEffect(() => {
    if (!lineup) return
    const id = setInterval(() => setTick((t) => t + 1), 2600)
    return () => clearInterval(id)
  }, [lineup])

  // Keyboard: 1-9 picks a state, arrows cycle seats.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = Number(e.key)
      if (n >= 1 && n <= STATES.length) setState(STATES[n - 1].id)
      if (e.key === 'ArrowRight') setSeat((s) => (s + 1) % SEATS.length)
      if (e.key === 'ArrowLeft') setSeat((s) => (s + SEATS.length - 1) % SEATS.length)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const lineupSeeds = useMemo(() => SEATS.map((_, i) => i * 13.7 + 3), [])
  const current = STATES.find((s) => s.id === state)!

  return (
    <div className="preview">
      <Canvas
        shadows={!low}
        dpr={low ? 1 : [1, 2]}
        camera={{ position: [0, 1.55, 4.6], fov: 34 }}
        gl={{ antialias: !low }}
      >
        <color attach="background" args={['#06070b']} />
        <fog attach="fog" args={['#06070b', 9, 22]} />
        <Suspense fallback={null}>
          <Lights low={low} />
          <Stage low={low} />
          {lineup ? (
            SEATS.map((_, i) => {
              const a = ((i - 3.5) / 8) * Math.PI * 0.9
              const st = LINEUP_CYCLE[(i + tick) % LINEUP_CYCLE.length]
              return (
                <Jumbler
                  key={i}
                  seat={i}
                  seed={lineupSeeds[i]}
                  state={st}
                  position={[Math.sin(a) * 3.2, 0, -Math.cos(a) * 3.2 + 2.2]}
                  rotation-y={-a * 0.6}
                  scale={0.85}
                />
              )
            })
          ) : (
            <Jumbler seat={seat} state={state} seed={7} />
          )}
        </Suspense>
        <OrbitControls
          target={[0, lineup ? 0.9 : 1.05, 0]}
          enablePan={false}
          minDistance={2}
          maxDistance={10}
          maxPolarAngle={Math.PI * 0.52}
          autoRotate={spin}
          autoRotateSpeed={1.2}
        />
        {!low && (
          <EffectComposer>
            <Bloom mipmapBlur intensity={0.9} luminanceThreshold={1} luminanceSmoothing={0.2} />
            <Vignette offset={0.25} darkness={0.85} />
          </EffectComposer>
        )}
      </Canvas>

      <header className="brand">
        <div className="brand-mark">JUMBLE GAMES</div>
        <div className="brand-sub">Contestant Lab · the Jumbler</div>
      </header>

      {!lineup && (
        <div className="lower-third" style={{ ['--seat' as string]: SEATS[seat].color }}>
          <div className="lt-seat">SEAT {SEATS[seat].name.toUpperCase()}</div>
          <div className="lt-state">{current.label}</div>
          <div className="lt-hint">{current.hint}</div>
        </div>
      )}

      <nav className="panel">
        <div className="row">
          {STATES.map((s, i) => (
            <button
              key={s.id}
              className={s.id === state && !lineup ? 'chip active' : 'chip'}
              onClick={() => {
                setLineup(false)
                setState(s.id)
              }}
              title={`${s.hint} (key ${i + 1})`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="row">
          {SEATS.map((s, i) => (
            <button
              key={s.name}
              className={i === seat && !lineup ? 'swatch active' : 'swatch'}
              style={{ background: s.color }}
              onClick={() => {
                setLineup(false)
                setSeat(i)
              }}
              aria-label={`Seat ${s.name}`}
              title={s.name}
            />
          ))}
          <span className="sep" />
          <button className={lineup ? 'chip active' : 'chip'} onClick={() => setLineup((v) => !v)}>
            Line-up of 8
          </button>
          <button className={spin ? 'chip active' : 'chip'} onClick={() => setSpin((v) => !v)}>
            Turntable
          </button>
          <button className={low ? 'chip active' : 'chip'} onClick={() => setLow((v) => !v)}>
            Low graphics
          </button>
        </div>
      </nav>
    </div>
  )
}
