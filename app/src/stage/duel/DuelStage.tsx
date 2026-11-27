import { Suspense, useEffect } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Environment, Lightformer } from '@react-three/drei'
import { Bloom, EffectComposer, Noise, Vignette } from '@react-three/postprocessing'
import * as THREE from 'three'
import { preloadCharacters } from '../../scene/characters/useCharacter'
import { drawGlyph } from '../../scene/jumbler/seats'
import { LENS, dolly, useBroadcastCamera } from '../broadcast'
import { crowdShot, hostShot, hostTalking } from '../shots'

const DUEL_HOST_AT: [number, number, number] = [-4.2, 0, 3.2]
const DUEL_HOST_YAW = 2.22
import { Dome } from '../Dome'
import { fx } from '../fx'
import { H, W, brandGradient, cipher, subtitle, title } from '../LedWalls'
import { useShow } from '../show'
import { OnAir } from '../OnAir'
import { Host } from '../trapdoor/Cast'
import { CAST, HOST_ID, ME } from '../trapdoor/round'
import '../stage.css'
import { DuelHud } from './DuelHud'
import { DuelSet, Finalists, TABLE_Y, faceAt, sideOf, vaultAt } from './DuelSet'
import { DuelShow } from './DuelShow'
import { ROUND_CAP, TRANSFER_AT, VERDICT_AT, useDuel, type DuelPhase } from './duel'

preloadCharacters([...CAST.map((c) => c.id), HOST_ID])

// The arena falls almost silent for the final: one pool of light on the table.
const TARGET: Record<DuelPhase, { light: number; mood: number }> = {
  loading: { light: 0.7, mood: 0.3 },
  intro: { light: 0.75, mood: 0.85 },
  choosing: { light: 0.22, mood: 0.2 },
  stepping: { light: 0.08, mood: 0.1 },
  checking: { light: 0.03, mood: 0.05 },
  reveal: { light: 0.2, mood: 0.4 },
  results: { light: 0.35, mood: 0.6 },
}

function DuelFx() {
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const st = useDuel.getState()
    fx.t = performance.now() / 1000 - st.phaseAt
    const tg = st.champion !== null ? { light: 1, mood: 1 } : TARGET[st.phase]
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
// Shot vocabulary, all from the +X side of the table (the host stands behind it, on −X):
//   SIDE: both finalists in frame, left and right, the table between them.
//   SHOULDER: over your shoulder (only when it's your move).
//   VAULT: high angle on the hider's half of the table.
const SIDE_POS = new THREE.Vector3(4.6, 2.45, 0)
const SIDE_AT = new THREE.Vector3(0, 1.15, 0)
/** Where the push-in during the wait ends; the reveal holds here. */
const SIDE_NEAR = new THREE.Vector3(3.9, 2.25, 0)

function DuelCamera() {
  useBroadcastCamera((shot, t) => {
    const st = useDuel.getState()
    const playing = st.finalists.includes(ME)
    const side = () => {
      shot.key = 'side'
      shot.pos.copy(SIDE_POS)
      shot.at.copy(SIDE_AT)
    }
    switch (st.phase) {
      case 'loading':
        shot.key = 'loading'
        shot.pos.set(Math.sin(t * 0.03) * 9, 5, Math.cos(t * 0.03) * 9)
        shot.at.set(0, TABLE_Y, 0)
        shot.smooth = 0.2
        break
      case 'intro': {
        if (fx.t > 1.2 && fx.t < 9 && hostTalking()) {
          hostShot(shot, DUEL_HOST_AT, DUEL_HOST_YAW)
          break
        }
        // One continuous crane from the roof down to the side of the table.
        shot.cut = fx.t > 1.2 // back from the host: a cut, not a swing
        const e = dolly(fx.t, 12)
        const a = 1.25 * (1 - e)
        const r = 11 - 6.4 * e
        shot.key = 'intro'
        shot.pos.set(Math.cos(a) * r, 10 - 7.55 * e, Math.sin(a) * r)
        shot.at.set(0, TABLE_Y + 0.17 * e, 0)
        shot.smooth = 0.6
        break
      }
      case 'choosing':
        if (playing && st.hider === ME && !st.locked[ME]) {
          shot.key = 'shoulder-hide'
          shot.pos.set(1.25, 2.6, 2.85)
          shot.at.set(0.25, TABLE_Y, 0.8)
        } else if (playing && st.guesser === ME && !st.locked[ME]) {
          shot.key = 'shoulder-call'
          shot.pos.set(-0.85, 2.15, 3.15)
          shot.at.set(0.1, 1.3, -1.2)
        } else side()
        break
      case 'stepping':
      case 'checking': {
        // Hold the two-shot and push in slowly across the whole wait. No cutting about.
        const e = dolly(st.phase === 'checking' ? fx.t + 3.2 : fx.t, 3.2 + st.phaseLength)
        shot.key = 'side'
        shot.pos.lerpVectors(SIDE_POS, SIDE_NEAR, e)
        shot.at.copy(SIDE_AT)
        shot.smooth = 1.1
        break
      }
      case 'reveal': {
        const v = st.verdict
        if (!v) break
        const k = performance.now() / 1000 - st.revealAt
        const hs = sideOf(v.hider)
        if (!playing) {
          // Spectators can't see inside the vault: hold the two-shot, where the whole story is.
          shot.key = 'side'
          shot.pos.copy(SIDE_NEAR)
          shot.at.copy(SIDE_AT)
          shot.smooth = 1.1
        } else if (k < TRANSFER_AT - 0.2) {
          // The vault opening, from above the hider's half.
          const at = vaultAt(hs)
          shot.key = 'vault'
          shot.pos.set(2.0, 2.35, hs * 0.45)
          shot.at.set(at.x, at.y + 0.05, at.z)
          shot.smooth = 0.75
        } else {
          // Back to the two-shot to watch the marbles cross and both reactions.
          shot.key = 'side-react'
          shot.pos.copy(SIDE_NEAR)
          shot.at.copy(SIDE_AT)
          shot.smooth = 0.9
        }
        break
      }
      case 'results':
        if (st.champion !== null && fx.t < 2.6) crowdShot(shot, Math.PI * 0.85, t)
        else if (st.champion !== null) {
          // The champion, medium, with a very slow arc towards their front.
          shot.cut = true
          const cs = sideOf(st.champion)
          const f = faceAt(cs)
          const a = 1.4 - 0.55 * dolly(fx.t - 2.6, 14)
          shot.key = 'champion'
          shot.pos.set(Math.sin(a) * 2.9, 1.9, f.z - cs * Math.cos(a) * 2.9)
          shot.at.set(f.x, 1.3, f.z)
          shot.smooth = 1.2
        } else side()
        break
    }
  })
  return null
}

// ---- LED walls ------------------------------------------------------------------------------
function names(ctx: CanvasRenderingContext2D, y: number) {
  const st = useDuel.getState()
  st.finalists.forEach((seat, i) => {
    const c = CAST[seat]
    const x = i === 0 ? W * 0.3 : W * 0.7
    ctx.save()
    ctx.translate(x - 130, y - 22)
    ctx.fillStyle = c.color
    drawGlyph(ctx, c.glyph, 44)
    ctx.fill()
    ctx.restore()
    ctx.font = '600 48px "Barlow Condensed", sans-serif'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#e8ecf4'
    ctx.fillText(seat === ME ? 'YOU' : c.name.toUpperCase(), x - 70, y)
    // Pouches are private: the wall never shows a count.
    ctx.fillStyle = '#7fdcff'
    ctx.font = '600 34px "Barlow Condensed", sans-serif'
    ctx.fillText(st.champion === null ? 'POUCH ENCRYPTED' : st.champion === seat ? 'CHAMPION' : 'RUNNER-UP', x - 70, y + 46)
  })
  ctx.font = '700 64px "Barlow Condensed", sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = '#ffd34d'
  ctx.fillText('VS', W / 2, y + 20)
}

function drawDuel(ctx: CanvasRenderingContext2D, time: number) {
  const st = useDuel.getState()
  ctx.fillStyle = '#04050a'
  ctx.fillRect(0, 0, W, H)
  const grad = brandGradient(ctx)
  const who = (s: number) => (s === ME ? 'YOU' : CAST[s].name.toUpperCase())
  switch (st.phase) {
    case 'loading':
    case 'intro':
      title(ctx, 'MARBLES DUEL', H * 0.36, 170, grad)
      subtitle(ctx, 'THE FINAL  ·  20 MARBLES  ·  TWO ENCRYPTED POUCHES', H * 0.6, '#e8ecf4', 46)
      names(ctx, H * 0.8)
      break
    case 'choosing': {
      const left = Math.max(0, Math.ceil(st.phaseLength - fx.t))
      title(ctx, `0:${String(left).padStart(2, '0')}`, H * 0.2, 130, left <= 5 && time % 1 < 0.5 ? '#ff3d5a' : '#ffffff')
      subtitle(ctx, `ROUND ${st.round} OF ${ROUND_CAP}  ·  ${who(st.hider)} HIDES  ·  ${who(st.guesser)} CALLS`, H * 0.4, '#ffd34d', 44)
      names(ctx, H * 0.66)
      break
    }
    case 'stepping':
    case 'checking':
      cipher(ctx, time, 'SEALED', 'ODD OR EVEN  ·  CHECKED WITHOUT LOOKING')
      break
    case 'reveal': {
      const v = st.verdict!
      const k = performance.now() / 1000 - st.revealAt
      if (k < VERDICT_AT) {
        title(ctx, `${v.call.toUpperCase()}?`, H * 0.32, 170, v.call === 'odd' ? '#ff3d8b' : '#38e1ff')
        subtitle(ctx, `${who(v.guesser)} CALLED IT`, H * 0.56, '#e8ecf4', 46)
      } else {
        title(ctx, v.right ? 'RIGHT!' : 'WRONG!', H * 0.32, 180, v.right ? '#8EE04A' : '#ff6b7a')
        subtitle(ctx, v.right ? `${who(v.guesser)} TAKES THE VAULT` : `${who(v.guesser)} PAYS ${who(v.hider)}`, H * 0.56, '#e8ecf4', 46)
      }
      names(ctx, H * 0.78)
      break
    }
    case 'results':
      if (st.champion !== null) {
        title(ctx, 'CHAMPION', H * 0.22, 140, grad)
        subtitle(ctx, `${who(st.champion)}  ·  ${st.ending === 'empty' ? 'CLEANED THEM OUT' : st.ending === 'coin' ? 'DEAD LEVEL · THE COIN DECIDED' : 'MORE MARBLES AFTER 6 ROUNDS'}`, H * 0.42, '#8EE04A', 44)
        names(ctx, H * 0.66)
      } else {
        title(ctx, `ROUND ${st.round} DONE`, H * 0.22, 120, grad)
        subtitle(ctx, `${ROUND_CAP - st.round} TO GO  ·  ONLY THE FINALISTS KNOW THE SCORE`, H * 0.42, '#ffd34d', 42)
        names(ctx, H * 0.66)
      }
      break
  }
}

function Ready() {
  const setLoaded = useDuel((s) => s.setLoaded)
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setLoaded()
      if (useShow.getState().carriedOver) useDuel.getState().ready()
    })
    return () => cancelAnimationFrame(id)
  }, [setLoaded])
  return null
}

export function DuelStage() {
  return (
    <div className="stage">
      <Canvas
        shadows={{ type: THREE.PCFShadowMap }}
        dpr={[1, 1.75]}
        camera={{ position: [0, 6, 10], fov: LENS, near: 0.05, far: 200 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}
      >
        <color attach="background" args={['#030408']} />
        <fogExp2 attach="fog" args={['#05060c', 0.03]} />
        <Environment resolution={256} frames={1}>
          <Lightformer form="rect" intensity={0.8} position={[0, 6, 6]} scale={[10, 3, 1]} />
          <Lightformer form="rect" intensity={0.7} color="#38e1ff" position={[-6, 3, 0]} rotation-y={Math.PI / 2} scale={[6, 2, 1]} />
          <Lightformer form="rect" intensity={0.7} color="#ff3d8b" position={[6, 3, 0]} rotation-y={-Math.PI / 2} scale={[6, 2, 1]} />
        </Environment>
        <ambientLight intensity={0.05} />
        <DuelFx />
        <DuelCamera />
        <Dome led={drawDuel} />
        <DuelSet />
        <Suspense fallback={null}>
          <Finalists />
          <Host position={DUEL_HOST_AT} yaw={DUEL_HOST_YAW} phaseSource="duel" />
          <Ready />
        </Suspense>
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur intensity={0.85} luminanceThreshold={0.85} luminanceSmoothing={0.2} />
          <Noise opacity={0.035} />
          <Vignette offset={0.18} darkness={0.9} />
        </EffectComposer>
      </Canvas>
      <DuelHud />
      <OnAir />
      <DuelShow />
    </div>
  )
}
