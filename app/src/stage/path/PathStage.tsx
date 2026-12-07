import { Suspense, useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Environment, Lightformer } from '@react-three/drei'
import * as THREE from 'three'
import { BroadcastPost } from '../BroadcastPost'
import { preloadCharacters } from '../../scene/characters/useCharacter'
import { drawGlyph } from '../../scene/jumbler/seats'
import { LENS, dolly, useBroadcastCamera } from '../broadcast'
import { hostShot, hostTalking } from '../shots'
import { Dome } from '../Dome'
import { fx } from '../fx'
import { H, W, brandGradient, cipher, subtitle, title } from '../LedWalls'
import { CAST, HOST_ID, ME } from '../trapdoor/round'
import { Host } from '../trapdoor/Cast'
import { PathField } from './Field'
import { PathHud } from './PathHud'
import { PathShow } from './PathShow'
import { Runners, runnerPositions } from './Runners'
import { CHASM_HALF_W, FINISH_Z, PROWS, ROUND_CAP, START_Z, rowZ, usePath, watching, type PathPhase } from './path'
import { useShow } from '../show'
import { OnAir } from '../OnAir'
import '../stage.css'

preloadCharacters([...CAST.map((c) => c.id), HOST_ID])

// ---- light levels per phase (the lighting rule: light = known, darkness = encrypted) -----
const TARGET: Record<PathPhase, { light: number; mood: number }> = {
  loading: { light: 0.8, mood: 0.3 },
  intro: { light: 0.9, mood: 0.85 },
  choosing: { light: 0.42, mood: 0.45 },
  stepping: { light: 0.2, mood: 0.25 },
  checking: { light: 0.05, mood: 0.08 },
  reveal: { light: 0.3, mood: 0.45 },
  results: { light: 0.95, mood: 0.95 },
}

function PathFx() {
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const st = usePath.getState()
    fx.t = performance.now() / 1000 - st.phaseAt
    const tg = TARGET[st.phase]
    fx.light += (tg.light - fx.light) * (1 - Math.exp(-dt * (tg.light < fx.light ? 2.2 : 3.5)))
    fx.mood += (tg.mood - fx.mood) * (1 - Math.exp(-dt * 1.5))
    fx.pit = 0
    fx.cold = 0
    fx.wash = 0
    fx.flash *= Math.exp(-dt * 4)
  })
  return null
}

// ---- camera -------------------------------------------------------------------------------
// Shot vocabulary: WIDE (the whole crossing from behind the start), BEHIND YOU (your next row),
// VERTIGO (down past your feet while you wait), RUNNER (behind whoever's verdict it is,
// clean cuts between runners), OVERHEAD (the path reveal).
function PathCamera() {
  useBroadcastCamera((shot, t) => {
    const st = usePath.getState()
    const me = runnerPositions[ME]
    const playing = st.row[ME] >= 0 && st.row[ME] < PROWS
    const midZ = (START_Z + FINISH_Z) / 2
    // Watching: the four runways are centre stage, so the wide sits lower and closer, on all four.
    const audience = watching(st.runners)
    const wide = (key = 'wide', push = 0) => {
      shot.key = key
      if (audience) {
        shot.pos.set(0, 7.4 - 1.2 * push, START_Z + 11.5 - 2.4 * push)
        shot.at.set(0, -0.4, midZ + 1.2)
      } else {
        shot.pos.set(0, 10.5 - 2 * push, START_Z + 11 - 2 * push)
        shot.at.set(0, -1, midZ)
      }
    }
    switch (st.phase) {
      case 'loading':
        shot.key = 'loading'
        shot.pos.set(Math.sin(t * 0.03) * 14, 12, 16)
        shot.at.set(0, -4, 0)
        shot.smooth = 0.2
        break
      case 'intro': {
        // The host's welcome to camera while Max talks; otherwise from inside the chasm,
        // rising with the pillars, then up and back to the wide.
        if (fx.t > 1.2 && fx.t < 9 && hostTalking()) {
          hostShot(shot, HOST_AT, HOST_YAW)
          break
        }
        shot.cut = fx.t > 1.2 // back from the host: a cut, not a swing
        const e = dolly(fx.t, 12)
        shot.key = 'intro'
        shot.pos.set(0, -7 + 17.5 * e, START_Z + 5 + 6 * e)
        shot.at.set(0, -2 + 1 * e, midZ - 1 + 1 * e)
        shot.smooth = 0.6
        break
      }
      case 'choosing':
        if (playing) {
          // Behind you, looking along your next row. Locked in: a step closer.
          const close = st.locked[ME] ? 0.72 : 1
          shot.key = 'behind-you'
          shot.pos.set(me.x * 0.7, me.y + 5.4 * close, me.z + 6.8 * close)
          shot.at.set(me.x * 0.7, -0.8, rowZ(st.row[ME]) - 1.2)
          shot.smooth = 1
        } else wide()
        break
      case 'stepping':
      case 'checking':
        if (playing) {
          // Vertigo: one slow move from looking down the drop past your feet up to your face.
          const e = dolly(st.phase === 'checking' ? fx.t + 3.2 : fx.t, 10)
          shot.key = 'vertigo'
          shot.pos.set(me.x + 1.4, me.y + 5.5 - 3 * e, me.z + 3.2 - 0.5 * e)
          shot.at.set(me.x, me.y - 3.5 + 4.6 * e, me.z - 1.2)
          shot.smooth = 1.2
        } else {
          wide('wide', dolly(st.phase === 'checking' ? fx.t + 3.2 : fx.t, 10))
          shot.smooth = 1.2
        }
        break
      case 'reveal': {
        const seat = st.revealed > 0 ? st.revealOrder[st.revealed - 1] : -1
        if (seat < 0) {
          wide()
          break
        }
        // Behind and above the runner (the same angle as your own steps), a touch to the outside
        // so the neighbouring runway stays out of frame; tilt down after them if they fall.
        const p = runnerPositions[seat]
        const low = Math.max(0, -p.y)
        const out = p.x >= 0 ? 1 : -1
        shot.key = `runner-${seat}-${st.round}`
        shot.cut = true
        shot.pos.set(p.x + out * 0.9, 3.3 + low * 0.25, p.z + 4.4)
        shot.at.set(p.x, Math.max(p.y, -3.5) + 0.6, p.z - 0.8)
        shot.smooth = 0.5
        break
      }
      case 'results':
        if (st.shownPath && !audience) {
          // High angle from behind the start, under the gantry, with the whole path in the
          // upper two thirds of the frame (clear of the results bar).
          shot.key = 'overhead'
          shot.pos.set(0, 9.8, START_Z + 4.5)
          shot.at.set(0, -3, midZ - 1.8)
          shot.smooth = 1.4
        } else wide()
        break
    }
  })
  return null
}

// ---- LED walls ----------------------------------------------------------------------------
function board(ctx: CanvasRenderingContext2D, y0: number, label: (seat: number) => string | null) {
  const st = usePath.getState()
  const rowH = 62
  st.runners.forEach((seat, i) => {
    const c = CAST[seat]
    const y = y0 + i * rowH
    const x = W * 0.16
    ctx.save()
    ctx.translate(x, y - 22)
    ctx.fillStyle = c.color
    drawGlyph(ctx, c.glyph, 44)
    ctx.fill()
    ctx.restore()
    ctx.font = '600 40px "Barlow Condensed", sans-serif'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#e8ecf4'
    ctx.fillText((seat === ME ? 'YOU' : c.name.toUpperCase()).padEnd(8), x + 64, y)
    // Rows crossed: 5 segments, then the finish.
    for (let r = 0; r < PROWS; r++) {
      ctx.fillStyle = r < st.row[seat] ? c.color : '#1e2330'
      ctx.fillRect(x + 260 + r * 96, y - 16, 86, 32)
    }
    const l = label(seat)
    if (l) {
      ctx.fillStyle = l.includes('CRUMBLE') ? '#ff6b7a' : l.includes('ACROSS') || l.includes('THROUGH') || l.includes('UP') ? '#8EE04A' : '#ffd34d'
      ctx.fillText(l, x + 260 + PROWS * 96 + 20, y)
    }
  })
}

function drawPath(ctx: CanvasRenderingContext2D, time: number) {
  const st = usePath.getState()
  ctx.fillStyle = '#04050a'
  ctx.fillRect(0, 0, W, H)
  const grad = brandGradient(ctx)
  const flashScan = st.scanFlash && performance.now() / 1000 - st.scanFlash.at < 2.6
  switch (st.phase) {
    case 'loading':
    case 'intro':
      title(ctx, 'HIDDEN PATH', H * 0.4, 180, grad)
      subtitle(ctx, 'GAME 2  ·  5 ROWS  ·  2 SAFE PILLARS A ROW  ·  ONE ENCRYPTED PATH', H * 0.74, '#e8ecf4', 46)
      break
    case 'choosing': {
      if (flashScan) {
        title(ctx, 'SCAN USED', H * 0.3, 160, '#38e1ff')
        subtitle(ctx, `${st.scanFlash!.seat === ME ? 'YOU' : CAST[st.scanFlash!.seat].name.toUpperCase()}  ·  A PRIVATE LOOK AT ONE PILLAR`, H * 0.55, '#bff4ff', 44)
        board(ctx, H * 0.68, () => null)
        break
      }
      const left = Math.max(0, Math.ceil(st.phaseLength - fx.t))
      title(ctx, `0:${String(left).padStart(2, '0')}`, H * 0.2, 130, left <= 5 && time % 1 < 0.5 ? '#ff3d5a' : '#ffffff')
      subtitle(ctx, `ROUND ${st.round} OF ${ROUND_CAP}  ·  COLUMNS ARE PRIVATE`, H * 0.38, '#ffd34d', 40)
      board(ctx, H * 0.53, (s) => (st.row[s] >= PROWS ? 'ACROSS' : st.locked[s] ? 'STEP SENT' : '…'))
      break
    }
    case 'stepping':
    case 'checking':
      cipher(ctx, time, 'ENCRYPTED', 'THE PATH IS HIDDEN  ·  SO IS EVERY STEP')
      break
    case 'reveal': {
      title(ctx, 'WHO MOVES UP?', H * 0.2, 130, '#ffffff')
      subtitle(ctx, 'ROWS ARE PUBLIC  ·  COLUMNS STAY SECRET', H * 0.38, '#7fdcff', 40)
      const shown = new Set(st.revealOrder.slice(0, st.revealed))
      board(ctx, H * 0.53, (s) =>
        st.row[s] >= PROWS && !shown.has(s) ? 'ACROSS' : shown.has(s) ? (st.advanced[s] ? (st.row[s] >= PROWS ? 'ACROSS!' : 'UP A ROW') : 'CRUMBLES') : '…',
      )
      break
    }
    case 'results':
      if (st.advancing) {
        title(ctx, st.shownPath && !watching(st.runners) ? 'THE PATH, DECRYPTED' : '2 GO THROUGH', H * 0.2, 120, grad)
        subtitle(ctx, st.advancing.includes(ME) ? 'YOU ARE THROUGH TO THE FINAL  ·  COVER DUEL' : 'THROUGH TO THE FINAL  ·  COVER DUEL', H * 0.38, '#8EE04A', 40)
        board(ctx, H * 0.53, (s) => (st.advancing!.includes(s) ? 'THROUGH' : 'OUT'))
      } else {
        title(ctx, `ROUND ${st.round} DONE`, H * 0.2, 120, grad)
        subtitle(ctx, `${ROUND_CAP - st.round} ROUND${ROUND_CAP - st.round === 1 ? '' : 'S'} LEFT  ·  FIRST 2 ACROSS GO THROUGH`, H * 0.38, '#ffd34d', 40)
        board(ctx, H * 0.53, (s) => (st.row[s] >= PROWS ? 'ACROSS' : null))
      }
      break
  }
}

/** The arena deck, with the chasm cut out of it. */
function Deck() {
  const geo = useMemo(() => {
    const shape = new THREE.Shape()
    shape.absarc(0, 0, 17.2, 0, Math.PI * 2, false)
    const hw = CHASM_HALF_W
    const hole = new THREE.Path()
    // Shape is in XY, rotated so +Y → −Z.
    hole.moveTo(-hw, -START_Z)
    hole.lineTo(hw, -START_Z)
    hole.lineTo(hw, -FINISH_Z)
    hole.lineTo(-hw, -FINISH_Z)
    hole.closePath()
    shape.holes.push(hole)
    return new THREE.ShapeGeometry(shape, 64)
  }, [])
  return (
    <mesh geometry={geo} rotation-x={-Math.PI / 2} position-y={-0.6} receiveShadow>
      <meshStandardMaterial color="#0b0d13" metalness={0.6} roughness={0.32} />
    </mesh>
  )
}

/** Cool moonlight over the gap, so the fog and pillar tops read even when it's dark. */
function Moon() {
  const light = useRef<THREE.DirectionalLight>(null)
  useFrame(() => {
    if (light.current) light.current.intensity = 0.25 + 1.2 * fx.light
  })
  return <directionalLight ref={light} position={[-6, 14, 4]} color="#a9bcff" castShadow shadow-mapSize={[1024, 1024]} />
}

function Ready() {
  const setLoaded = usePath((s) => s.setLoaded)
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setLoaded()
      // Straight on from Game 1: no "Enter" click needed (audio is already running).
      if (useShow.getState().carriedOver) usePath.getState().ready()
    })
    return () => cancelAnimationFrame(id)
  }, [setLoaded])
  return null
}

/** A narrow cold light on your pillar while you wait: the one thing you know. */
function SpotOnYou() {
  const light = useRef<THREE.SpotLight>(null)
  const target = useMemo(() => new THREE.Object3D(), [])
  useFrame(() => {
    const st = usePath.getState()
    const me = runnerPositions[ME]
    target.position.set(me.x, me.y, me.z)
    target.updateMatrixWorld()
    const on = st.locked[ME] && (st.phase === 'stepping' || st.phase === 'checking' || st.phase === 'choosing') ? 1 : 0
    if (light.current) {
      light.current.position.set(me.x + 0.4, me.y + 9, me.z + 1.2)
      light.current.intensity += (on * 220 - light.current.intensity) * 0.08
    }
  })
  return (
    <>
      <primitive object={target} />
      <spotLight ref={light} target={target} color="#cfe6ff" angle={0.16} penumbra={0.6} distance={16} decay={1.2} intensity={0} />
    </>
  )
}

const HOST_AT: [number, number, number] = [-6.2, 0, START_Z + 2.6]
const HOST_YAW = 0.9

export function PathStage() {
  return (
    <div className="stage">
      <Canvas
        shadows={{ type: THREE.PCFShadowMap }}
        dpr={[1, 1.75]}
        camera={{ position: [0, 9, 19], fov: LENS, near: 0.1, far: 200 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}
        onPointerMissed={() => usePath.getState().setHover(null)}
      >
        <color attach="background" args={['#030408']} />
        <fogExp2 attach="fog" args={['#070912', 0.018]} />
        <Environment resolution={256} frames={1}>
          <Lightformer form="rect" intensity={1} position={[0, 6, 8]} scale={[12, 3, 1]} />
          <Lightformer form="rect" intensity={0.8} color="#38e1ff" position={[-8, 3, 0]} rotation-y={Math.PI / 2} scale={[8, 2, 1]} />
          <Lightformer form="rect" intensity={0.8} color="#ff3d8b" position={[8, 3, 0]} rotation-y={-Math.PI / 2} scale={[8, 2, 1]} />
        </Environment>
        <PathFx />
        <PathCamera />
        <Dome led={drawPath} />
        <Deck />
        <Moon />
        <PathField />
        <SpotOnYou />
        <Suspense fallback={null}>
          <Runners />
          <Host position={HOST_AT} yaw={HOST_YAW} phaseSource="path" />
          <Ready />
        </Suspense>
        <BroadcastPost />
      </Canvas>
      <PathHud />
      <OnAir />
      <PathShow />
    </div>
  )
}

