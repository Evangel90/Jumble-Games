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
import { CHASM_HALF_W, FINISH_Z, PROWS, ROUND_CAP, START_Z, colX, howDecided, jumped, rowZ, usePath, watching, type PathPhase } from './path'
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
// Shot vocabulary: WIDE (the whole crossing from behind the start), OVER YOUR SHOULDER (your next
// row, all eight pillars), ON THE PILLAR (one unbroken shot from the moment you jump until the
// first verdict: it follows the jump from behind, then arcs slowly round to your face, level),
// then THE WAIT, a director's sequence of held shots with clean cuts for as long as the chain takes
// to encrypt, check and decrypt: a RIVAL on their pillar, SIDE ON along your row, the
// HIGH shot from the finish with every runner facing the lens, a CLOSE on your face, and round
// again with the next rival; VERDICT (in front of whoever's turn it is, so the face and
// the pillar are both in shot; clean cuts between runners), RESET (back out to the field between
// rounds), OVERHEAD (the path reveal).
/** When you left the ground this round (performance seconds), for the arc. */
const jumpClock = { key: '', at: 0 }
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
    // Which side of you the camera works from: the open side of the field, so an edge column
    // never puts the lens outside the rails.
    const side = me.x > 0.4 ? -1 : 1
    const onPillar = playing && jumped(st)
    const roundKey = `${st.game}-${st.round}`
    if (onPillar && jumpClock.key !== roundKey) {
      jumpClock.key = roundKey
      jumpClock.at = performance.now() / 1000
    }
    const sinceJump = performance.now() / 1000 - jumpClock.at
    // One shot from the jump to the first verdict, whatever the chain is doing underneath: from
    // behind you round to a front three-quarter, at head height with the horizon level, the drop
    // under your feet and the far side behind you. Then it only creeps closer.
    const onThePillar = () => {
      const e = dolly(Math.max(0, sinceJump - 0.9), 13)
      const creep = Math.min(1, Math.max(0, sinceJump - 14) / 30)
      const a = side * (0.55 + 1.9 * e)
      const r = 5 - 0.9 * e - 0.7 * creep
      shot.key = 'on-pillar'
      shot.pos.set(me.x + Math.sin(a) * r, 2.35 - 0.5 * e, me.z + Math.cos(a) * r)
      shot.at.set(me.x, Math.max(me.y, 0) * 0.6 + 1.2, me.z)
      shot.smooth = 0.9
    }
    // ---- the wait: while steps are encrypted, checked and decrypted --------------------------
    // Held shots (3.6 to 4.6 s each, clean cuts), in a fixed order so it reads as a directed
    // sequence and never ping-pongs. It runs for as long as the chain takes and loops with the
    // next rival each time round.
    const rivals = st.runners.filter((s) => s !== ME && st.row[s] < PROWS)
    const rivalShot = (seat: number, n: number, tau: number) => {
      const p = runnerPositions[seat]
      const out = Math.abs(p.x) > 9.5 || audience ? Math.sign(p.x || 1) : -Math.sign(p.x)
      const e = dolly(tau, 4)
      shot.key = `wait-rival-${seat}-${n}`
      shot.cut = true
      shot.fov = 36
      shot.pos.set(p.x + out * (1.7 - 0.25 * e), 1.75, p.z - 4.7 + 0.5 * e)
      shot.at.set(p.x, 1.2, p.z)
    }
    const highShot = (n: number, tau: number) => {
      // From the finish platform, in front of the arch: every runner faces the lens, the whole
      // crossing between them and us.
      const e = dolly(tau, 5)
      shot.key = `wait-high-${n}`
      shot.cut = true
      // Aimed at the runners, not the middle of the field, so they sit in the centre of the frame.
      const zAt = audience ? START_Z - 3.5 : me.z - 1.2
      shot.fov = 33
      shot.pos.set(audience ? 0 : me.x * 0.3, 5.6 - 0.4 * e, FINISH_Z - 1.6 + 0.6 * e)
      shot.at.set(audience ? 0 : me.x * 0.55, 0.4, zAt)
    }
    const waitSequence = (tw: number) => {
      const ARC = 4.6
      if (!audience && tw < ARC) return onThePillar()
      const u0 = audience ? tw : tw - ARC
      const cycle = audience ? [5, 3.6, 4.4, 3.6] : [3.6, 3.8, 4.4, 4.6]
      const total = cycle.reduce((a, b) => a + b, 0)
      const n = Math.floor(u0 / total)
      let u = u0 - n * total
      let seg = 0
      while (u >= cycle[seg]) u -= cycle[seg++]
      const rival = (k: number) => rivals[(audience ? 2 * n + k : n) % Math.max(1, rivals.length)]
      if (audience) {
        if (seg === 0 || !rivals.length) {
          wide(`wait-wide-${n}`, dolly(u, 6) * 0.6)
          shot.cut = n > 0
        } else if (seg === 1) rivalShot(rival(0), n, u)
        else if (seg === 2) highShot(n, u)
        else rivalShot(rival(1), n, u)
        return
      }
      if (seg === 0 && rivals.length) rivalShot(rival(0), n, u)
      else if (seg <= 1) {
        // Side on, low, just above the pillar tops of your row: you in profile, alone on your
        // pillar, with the row stretching away and the drop under it. A slow track along the row.
        const e = dolly(u, 4.5)
        shot.key = `wait-side-${n}`
        shot.cut = true
        shot.fov = 36
        shot.pos.set(me.x + side * (4.6 - 0.5 * e), 0.85, me.z + 0.9 - 0.5 * e)
        shot.at.set(me.x, 1.1, me.z)
      } else if (seg === 2) highShot(n, u)
      else closeOnYou(n, u)
    }
    /** Your face, from just off your eyeline, easing in: the last shot before the verdicts. */
    const closeOnYou = (n: number, tau: number) => {
      const e = dolly(tau, 5)
      shot.key = `wait-close-${n}`
      shot.cut = true
      shot.fov = 30
      shot.pos.set(me.x + side * (1.1 - 0.15 * e), 1.7, me.z - 3.7 + 0.5 * e)
      shot.at.set(me.x, 1.38, me.z)
    }
    /** Seconds into the wait: from your jump; watching, from the moment every step is in. */
    const waited = audience ? (st.phase === 'checking' ? fx.t + 3.2 : fx.t) : sinceJump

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
        if (onPillar) waitSequence(waited)
        else if (playing) {
          // Over your shoulder: you in the lower third, the whole next row across the frame and
          // the rows after it running away to the far side. It leans a little towards the pillar
          // you're looking at.
          const focus = st.hover ?? st.myPick
          const lean = focus === null ? 0 : (colX(focus) - me.x * 0.35) * 0.12
          shot.key = 'behind-you'
          shot.pos.set(me.x * 0.45 + lean * 0.5, me.y + 4.3, me.z + 6.4)
          shot.at.set(me.x * 0.35 + lean, -0.5, rowZ(st.row[ME]) - 1.6)
          shot.smooth = 1
        } else wide()
        break
      case 'stepping':
      case 'checking':
        if (playing || audience) waitSequence(waited)
        else {
          wide('wide', dolly(st.phase === 'checking' ? fx.t + 3.2 : fx.t, 10))
          shot.smooth = 1.2
        }
        break
      case 'reveal': {
        const seat = st.revealed > 0 ? st.revealOrder[st.revealed - 1] : -1
        if (seat < 0) {
          // On your face until the first verdict.
          if (playing) closeOnYou(99, fx.t)
          else wide()
          break
        }
        // In front of the runner and a little to one side, level: the face, the pillar under them
        // and the drop, with headroom for raised arms. An advance holds there and eases in; on a
        // miss the camera backs off and tilts gently down after them.
        const p = runnerPositions[seat]
        const fall = Math.max(0, -p.y)
        // Runways: shoot from between the lanes' open side, so the neighbour stays behind the subject.
        const out = seat === ME ? side : Math.abs(p.x) > 9.5 || audience ? Math.sign(p.x || 1) : -Math.sign(p.x)
        const since = performance.now() / 1000 - st.revealAt[seat]
        const push = dolly(since, 3)
        shot.key = `runner-${seat}-${st.round}`
        shot.cut = true
        shot.fov = seat === ME ? 34 : 36
        // On a fall it also slides sideways, so the next pillar doesn't stand between the lens and the runner.
        shot.pos.set(p.x + out * (1.3 - 0.2 * push + 0.55 * fall), 1.7 + fall * 0.3, p.z - 5 + 0.5 * push - fall * 0.3)
        shot.at.set(p.x, Math.max(p.y, -4) + 1.25, p.z)
        shot.smooth = 0.45
        break
      }
      case 'results':
        if (st.shownPath && st.advancing && !audience) {
          // High angle from behind the start, under the gantry, with the whole path in the
          // upper two thirds of the frame (clear of the results bar).
          shot.key = 'overhead'
          shot.pos.set(0, 9.8, START_Z + 4.5)
          shot.at.set(0, -3, midZ - 1.8)
          shot.smooth = 1.4
        } else if (playing && !st.advancing) {
          // Between rounds: back out from you to the field, ready for the next row.
          const e = dolly(fx.t, 6)
          shot.key = 'reset'
          shot.pos.set(me.x * 0.5, 5.2 + 2.4 * e, me.z + 7 + 2.5 * e)
          shot.at.set(me.x * 0.4, -0.6, rowZ(Math.min(st.row[ME], PROWS - 1)) - 1.4)
          shot.smooth = 1.3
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
  switch (st.phase) {
    case 'loading':
    case 'intro':
      title(ctx, 'HIDDEN PATH', H * 0.4, 180, grad)
      subtitle(ctx, 'GAME 2  ·  5 ROWS  ·  2 SAFE PILLARS A ROW  ·  ONE ENCRYPTED PATH', H * 0.74, '#e8ecf4', 46)
      break
    case 'choosing': {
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
      if (st.draw && !st.advancing) {
        title(ctx, 'THE WHEEL DECIDES', H * 0.2, 120, '#ffd34d')
        subtitle(ctx, `${st.draw.tied.length} LEVEL FOR ${st.draw.won.length === 1 ? 'THE LAST PLACE' : `${st.draw.won.length} PLACES`}  ·  ENCRYPTED RANDOMNESS`, H * 0.38, '#e8ecf4', 40)
        board(ctx, H * 0.53, (s) => (st.draw!.tied.includes(s) ? 'ON THE WHEEL' : st.row[s] >= PROWS ? 'ACROSS' : null))
      } else if (st.advancing) {
        title(ctx, st.shownPath && !watching(st.runners) ? 'THE PATH, DECRYPTED' : '2 GO THROUGH', H * 0.2, 120, grad)
        const d = howDecided(st, st.advancing)
        const tie = d.kind === 'draw' || d.kind === 'capDraw'
        subtitle(
          ctx,
          tie
            ? `${d.tied.length} LEVEL FOR ${d.places === 1 ? 'THE LAST PLACE' : `${d.places} PLACES`}  ·  DECIDED BY THE WHEEL`
            : d.kind === 'cap'
              ? `${ROUND_CAP} ROUNDS UP  ·  THE FURTHEST GO THROUGH`
              : 'FIRST TWO ACROSS  ·  THROUGH TO THE COVER DUEL',
          H * 0.38,
          tie ? '#ffd34d' : '#8EE04A',
          40,
        )
        board(ctx, H * 0.53, (s) => (st.advancing!.includes(s) ? (tie && d.won.includes(s) ? 'THROUGH · WHEEL' : 'THROUGH') : tie && d.tied.includes(s) ? 'OUT · WHEEL' : 'OUT'))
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
    const on = jumped(st) && (st.phase === 'stepping' || st.phase === 'checking' || st.phase === 'choosing') ? 1 : 0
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

