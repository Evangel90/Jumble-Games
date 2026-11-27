import { Suspense, useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Environment, Lightformer, SpotLight } from '@react-three/drei'
import { Bloom, EffectComposer, Noise, Vignette } from '@react-three/postprocessing'
import * as THREE from 'three'
import { create } from 'zustand'
import { useCharacter } from '../scene/characters/useCharacter'
import { preloadCharacters } from '../scene/characters/useCharacter'
import { drawGlyph } from '../scene/jumbler/seats'
import { LENS, dolly, useBroadcastCamera } from '../stage/broadcast'
import { Dome } from '../stage/Dome'
import { H, W, brandGradient, glyphRow, subtitle, title } from '../stage/LedWalls'
import { fx } from '../stage/fx'
import { setConeOpacity } from '../stage/cone'
import { CAST, HOST_ID } from '../stage/trapdoor/round'

preloadCharacters([...CAST.map((c) => c.id), HOST_ID])

/**
 * Front of house: the Dome before the show. One persistent 3D set behind the title, the
 * contestant select and the online lobby. The eight contestants stand on lit pedestals in an
 * arc; the host works the crowd at the side. The overlay (Lobby.tsx) only says which shot.
 */
export type FrontView = 'title' | 'select' | 'lobby'

export const useFront = create<{
  view: FrontView
  /** The contestant in focus (select) or your seat (lobby). */
  focus: number
  /** Bumps on every new pick, so the picked contestant celebrates. */
  cheer: number
  /** Seats taken in the online room (lit pedestals). */
  taken: number[]
}>(() => ({ view: 'title', focus: 0, cheer: 0, taken: [] }))

const N = CAST.length
/** Pedestal positions: a shallow arc facing the audience camera (+Z). */
export const PEDESTALS = CAST.map((_, i) => {
  const k = i - (N - 1) / 2
  return new THREE.Vector3(k * 1.62, 0.36, -0.11 * k * k)
})
const FACE_AT = new THREE.Vector3(0, 0, 11)
const HOST_POS = new THREE.Vector3(-8.2, 0, 2.6)

function glyphTexture(seat: number) {
  const c = CAST[seat]
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = c.color
  drawGlyph(ctx, c.glyph, 128)
  ctx.fill()
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function Pedestal({ seat }: { seat: number }) {
  const c = CAST[seat]
  const ring = useRef<THREE.MeshBasicMaterial>(null)
  const plate = useRef<THREE.MeshBasicMaterial>(null)
  const tex = useMemo(() => glyphTexture(seat), [seat])
  const col = useMemo(() => new THREE.Color(c.color), [c.color])
  useFrame(({ clock }) => {
    const f = useFront.getState()
    const on = f.view === 'lobby' ? f.taken.includes(seat) || f.focus === seat : f.view === 'title' || f.focus === seat
    const pulse = f.focus === seat && f.view !== 'title' ? 1.6 + 0.5 * Math.sin(clock.elapsedTime * 3) : 1
    const k = on ? 1.1 * pulse : 0.18
    ring.current?.color.copy(col).multiplyScalar(k * 1.6)
    plate.current?.color.setScalar(on ? 1.4 * pulse : 0.25)
  })
  const p = PEDESTALS[seat]
  const yaw = Math.atan2(FACE_AT.x - p.x, FACE_AT.z - p.z)
  return (
    <group position={[p.x, 0, p.z]} rotation-y={yaw}>
      <mesh position-y={0.18} castShadow receiveShadow>
        <cylinderGeometry args={[0.62, 0.7, 0.36, 48]} />
        <meshStandardMaterial color="#10131c" metalness={0.7} roughness={0.28} />
      </mesh>
      <mesh position-y={0.365} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[0.55, 0.62, 64]} />
        <meshBasicMaterial ref={ring} toneMapped={false} />
      </mesh>
      {/* Glyph plate on the front face. */}
      <mesh position={[0, 0.18, 0.69]} rotation-x={-0.11}>
        <planeGeometry args={[0.22, 0.22]} />
        <meshBasicMaterial ref={plate} map={tex} transparent alphaTest={0.3} toneMapped={false} />
      </mesh>
    </group>
  )
}

function Figure({ seat }: { seat: number }) {
  const c = CAST[seat]
  const char = useCharacter(c.id, 'idle')
  const seen = useRef({ cheer: 0, back: 0 })
  const p = PEDESTALS[seat]
  const yaw = Math.atan2(FACE_AT.x - p.x, FACE_AT.z - p.z)
  useFrame(({ clock }) => {
    const f = useFront.getState()
    const t = clock.elapsedTime
    if (f.focus === seat && f.cheer !== seen.current.cheer && f.view !== 'title') {
      seen.current.cheer = f.cheer
      char.play('victory', { restart: true, fade: 0.25 })
      seen.current.back = t + 2.6
    } else if (seen.current.back && t > seen.current.back) {
      seen.current.back = 0
      char.play('idle', { fade: 0.6 })
    }
  })
  return (
    <group position={[p.x, p.y, p.z]} rotation-y={yaw}>
      <primitive object={char.scene} />
    </group>
  )
}

function HostFigure() {
  const char = useCharacter(HOST_ID, 'victory')
  const yaw = Math.atan2(-HOST_POS.x * 0.4, FACE_AT.z - HOST_POS.z)
  const next = useRef(4)
  useFrame(({ clock }) => {
    // Working the crowd: a big wave now and then, otherwise relaxed.
    const t = clock.elapsedTime
    if (t > next.current) {
      next.current = t + 7 + Math.random() * 4
      char.play(char.current() === 'idle' ? 'victory' : 'idle', { restart: true, fade: 0.5 })
    }
  })
  return (
    <group position={HOST_POS} rotation-y={yaw}>
      <primitive object={char.scene} />
    </group>
  )
}

function StageDeck() {
  const rim = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(({ clock }) => {
    const v = 0.9 + 0.25 * Math.sin(clock.elapsedTime * 1.3)
    rim.current?.color.setRGB(0.2 * v, 1.2 * v, 1.6 * v)
  })
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[17.2, 96]} />
        <meshStandardMaterial color="#0a0c12" metalness={0.65} roughness={0.3} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.01}>
        <ringGeometry args={[8.9, 9.05, 128]} />
        <meshBasicMaterial ref={rim} toneMapped={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.012}>
        <ringGeometry args={[12.4, 12.46, 128]} />
        <meshBasicMaterial color="#ff3d8b" toneMapped={false} />
      </mesh>
    </group>
  )
}

/** A hard white key on whoever's in focus; soft fill on the rest. */
function FocusSpot() {
  const light = useRef<THREE.SpotLight>(null)
  const target = useMemo(() => new THREE.Object3D(), [])
  const cur = useRef(new THREE.Vector3())
  useFrame((_, dt) => {
    const f = useFront.getState()
    const p = PEDESTALS[f.focus]
    cur.current.lerp(p, 1 - Math.exp(-dt * 5))
    target.position.set(cur.current.x, 0.4, cur.current.z)
    target.updateMatrixWorld()
    if (light.current) {
      light.current.position.set(cur.current.x + 0.6, 9, cur.current.z + 2.4)
      const on = f.view === 'title' ? 0 : 1
      light.current.intensity += (on * 420 - light.current.intensity) * (1 - Math.exp(-dt * 4))
      setConeOpacity(light.current, 0.4 * (light.current.intensity / 420))
    }
  })
  return (
    <>
      <primitive object={target} />
      <SpotLight
        ref={light}
        target={target}
        color="#fff4e6"
        angle={0.16}
        penumbra={0.5}
        distance={16}
        attenuation={11}
        anglePower={6}
        opacity={0.4}
        radiusTop={0.06}
        radiusBottom={1.4}
        castShadow
      />
    </>
  )
}

function LineupLight() {
  const target = useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(0, 1, 0)
    return o
  }, [])
  return (
    <>
      <primitive object={target} />
      <spotLight target={target} position={[0, 10, 10]} angle={0.55} penumbra={0.8} intensity={420} color="#e9eeff" castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.0004} />
      <spotLight target={target} position={[-9, 4, 3]} angle={0.6} penumbra={1} intensity={160} color="#38e1ff" />
      <spotLight target={target} position={[9, 4, 3]} angle={0.6} penumbra={1} intensity={160} color="#ff3d8b" />
    </>
  )
}

/** The big screens before the show: the brand, a live line-up, tonight's running order. */
function drawFront(ctx: CanvasRenderingContext2D, time: number) {
  ctx.fillStyle = '#04050a'
  ctx.fillRect(0, 0, W, H)
  ctx.shadowBlur = 0
  const f = useFront.getState()
  const page = Math.floor(time / 6) % 2
  if (page === 0 || f.view === 'title') {
    ctx.save()
    ctx.shadowColor = '#ff3d8b'
    ctx.shadowBlur = 30
    title(ctx, 'JUMBLE GAMES', H * 0.36, 190, brandGradient(ctx))
    ctx.restore()
    subtitle(ctx, time % 1.4 < 0.9 ? '●  LIVE TONIGHT  ·  8 PLAYERS  ·  3 GAMES  ·  1 CHAMPION' : '    LIVE TONIGHT  ·  8 PLAYERS  ·  3 GAMES  ·  1 CHAMPION', H * 0.66, '#e8ecf4', 48)
    subtitle(ctx, 'EVERY SECRET ENCRYPTED ON-CHAIN', H * 0.82, '#38e1ff', 36)
  } else {
    title(ctx, 'MEET THE PLAYERS', H * 0.24, 120, '#ffffff')
    glyphRow(ctx, H * 0.46, 120, (s) => (f.view === 'lobby' ? (f.taken.includes(s) ? 'lit' : 'dim') : s === f.focus ? 'lit' : 'dim'))
    subtitle(ctx, 'TRAPDOOR FLOOR  ›  HIDDEN PATH  ›  MARBLES DUEL', H * 0.86, '#ffd34d', 44)
  }
}

/** Shots. Portrait screens get the same framing from a little further back. */
function Director() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const since = useRef({ view: '' as FrontView | '', at: 0, focus: -1 })
  useBroadcastCamera((shot, t) => {
    const f = useFront.getState()
    const S = since.current
    if (S.view !== f.view) {
      S.view = f.view
      S.at = t
    }
    // Front-of-house energy: lights up, crowd buzzing.
    fx.light += (1 - fx.light) * 0.05
    fx.mood += ((f.view === 'title' ? 0.75 : 0.55) - fx.mood) * 0.02
    fx.wash = 0
    fx.cold = 0
    switch (f.view) {
      case 'title': {
        // A slow crane across the front of the dome, then a gentle sway.
        const e = dolly(t - S.at, 9)
        const a = -0.55 + 0.55 * e + Math.sin((t - S.at) * 0.06) * 0.25 * e
        // Wide screens: the line-up sits right of the menu. Phones: centred, above it.
        const off = camera.aspect > 1.2 ? -4.2 * e : 0
        const low = camera.aspect < 1 ? -1.4 * e : 0
        shot.key = 'title'
        shot.pos.set(Math.sin(a) * (16 - 3 * e) + off, 7.5 - 3.4 * e, Math.cos(a) * (16 - 3 * e))
        shot.at.set(off, 1.6 + 0.6 * (1 - e) + low, 0)
        shot.smooth = 0.5
        break
      }
      case 'select': {
        const p = PEDESTALS[f.focus]
        const dir = new THREE.Vector3(FACE_AT.x - p.x, 0, FACE_AT.z - p.z).normalize()
        shot.key = `select-${f.focus}`
        // Desktop: the contestant left of centre, the card on the right. Phones: high in frame,
        // above the bottom sheet.
        const portrait = camera.aspect < 1
        const side = portrait ? 0 : 0.9
        shot.pos.set(p.x + dir.x * 4.2 + 0.5 + side, portrait ? 1.2 : 1.75, p.z + dir.z * 4.2)
        shot.at.set(p.x + side, portrait ? 0.15 : 1.2, p.z)
        shot.smooth = 0.55
        shot.force = true
        break
      }
      case 'lobby': {
        const a = Math.sin((t - S.at) * 0.07) * 0.18
        shot.key = 'lobby'
        const portrait = camera.aspect < 1
        // Wide screens: the whole line-up left of the panel. Phones: above the bottom sheet.
        const r = portrait ? 11.5 : 14.5
        const off = portrait ? 0 : 4.6
        shot.pos.set(Math.sin(a) * r + off, portrait ? 3.4 : 4, Math.cos(a) * r)
        shot.at.set(off, portrait ? -0.6 : 1, 0)
        shot.smooth = 0.9
        break
      }
    }
  })
  return null
}

function Mounted({ onReady }: { onReady?: () => void }) {
  useEffect(() => {
    const id = requestAnimationFrame(() => onReady?.())
    return () => cancelAnimationFrame(id)
  }, [onReady])
  return null
}

export function FrontScene({ onReady }: { onReady?: () => void }) {
  return (
    <div className="front-canvas">
      <Canvas shadows={{ type: THREE.PCFShadowMap }} dpr={[1, 1.75]} camera={{ position: [0, 6, 16], fov: LENS, near: 0.1, far: 200 }} gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}>
        <color attach="background" args={['#030408']} />
        <fogExp2 attach="fog" args={['#05060c', 0.02]} />
        <Environment resolution={256} frames={1}>
          <Lightformer form="rect" intensity={1.3} position={[0, 6, 8]} scale={[12, 3, 1]} />
          <Lightformer form="rect" intensity={1} color="#38e1ff" position={[-8, 3, 0]} rotation-y={Math.PI / 2} scale={[8, 2, 1]} />
          <Lightformer form="rect" intensity={1} color="#ff3d8b" position={[8, 3, 0]} rotation-y={-Math.PI / 2} scale={[8, 2, 1]} />
        </Environment>
        <Director />
        <Dome led={drawFront} />
        <StageDeck />
        <LineupLight />
        <FocusSpot />
        {CAST.map((c) => (
          <Pedestal key={c.id} seat={c.seat} />
        ))}
        <Suspense fallback={null}>
          {CAST.map((c) => (
            <Figure key={c.id} seat={c.seat} />
          ))}
          <HostFigure />
          <Mounted onReady={onReady} />
        </Suspense>
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur intensity={0.8} luminanceThreshold={0.9} luminanceSmoothing={0.2} />
          <Noise opacity={0.03} />
          <Vignette offset={0.25} darkness={0.8} />
        </EffectComposer>
      </Canvas>
    </div>
  )
}
