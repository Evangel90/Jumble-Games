import { Suspense, useEffect } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Environment, Lightformer } from '@react-three/drei'
import * as THREE from 'three'
import { BroadcastPost } from '../BroadcastPost'
import { preloadCharacters } from '../../scene/characters/useCharacter'
import { drawGlyph } from '../../scene/jumbler/seats'
import { LENS, dolly, useBroadcastCamera, type Shot } from '../broadcast'
import { crowdShot, hostShot, hostTalking } from '../shots'

// The host stands off the platform's −X side, clear of both rows and the side camera.
const DUEL_HOST_AT: [number, number, number] = [-3.9, 0, 0]
const DUEL_HOST_YAW = Math.PI / 2
import { Dome } from '../Dome'
import { fx } from '../fx'
import { H, W, brandGradient, cipher, subtitle, title } from '../LedWalls'
import { useShow } from '../show'
import { OnAir } from '../OnAir'
import { Host } from '../trapdoor/Cast'
import { CAST, HOST_ID, ME } from '../trapdoor/round'
import '../stage.css'
import { Celebration, SetFill } from './DuelDressing'
import { DuelHud } from './DuelHud'
import { DuelSet, Finalists } from './DuelSet'
import { DuelShow } from './DuelShow'
import { BREAK_ROUND, CHECK_S, IMPACT_AT, ROUND_CAP, START_LIVES, STEP_S, livesShown, opponentOf, useDuel, type DuelPhase } from './duel'
import { CEREMONY, COVER_Z, HEART, PODIUM_H, STAND_Z, heartPath, slotX, suspense } from './layout'

preloadCharacters([...CAST.map((c) => c.id), HOST_ID])

// The arena falls almost silent for the final: the rows are lit only when they're known.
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
    // The sealed wait: tension climbs to the reveal (online the wait's length isn't known, so it climbs over 12 s).
    const sealed = st.phase === 'stepping' || st.phase === 'checking'
    const into = st.phase === 'checking' ? STEP_S + fx.t : fx.t
    const want = sealed ? Math.min(1, into / (st.online ? 12 : STEP_S + CHECK_S)) : 0
    suspense.level += (want - suspense.level) * (1 - Math.exp(-dt * (sealed ? 6 : 3)))
    suspense.phase += dt * (1.6 + 4.4 * suspense.level)
  })
  return null
}

// ---- camera -------------------------------------------------------------------------------
// Shot vocabulary:
//   BACK: high behind the near row (yours, when you play), looking across at the far row.
//   SIDE: raised, from +X: both rows in frame, the paint crossing between them.
const BACK_POS = new THREE.Vector3(0, 4.9, 11.2)
// Aimed low, so both rows sit in the upper two thirds of the frame, clear of the controls.
const BACK_AT = new THREE.Vector3(0, 0.1, 0.9)
/** Where the push-in during the wait ends. */
const BACK_NEAR = new THREE.Vector3(0, 4.4, 10.0)
const SIDE_POS = new THREE.Vector3(7.3, 3.3, 0)
const SIDE_AT = new THREE.Vector3(0, 0.95, 0)
/** How long the push-in behind your finalist lasts during the shoot-out. */
const REVEAL_PUSH_S = 6

/**
 * While moves are sealed the director cuts round the set every few seconds, each shot a slow
 * steady dolly: nothing on screen changes, so the pictures have to carry the wait.
 *   top   a crane coming down over both rows
 *   far   low along the front of the far row's covers: which one?
 *   near  the same along the near row
 *   aim   pushing in on the cover you sealed your shot at
 *   mine  your finalist, down behind the cover you chose
 *   back  the view across the covers, pushing in
 */
type Beat = 'top' | 'far' | 'near' | 'aim' | 'mine' | 'back'
const BEAT_S = 2.5
const SEALED_PLAYING: Beat[] = ['top', 'mine', 'aim', 'far']
const SEALED_WATCHING: Beat[] = ['top', 'far', 'near', 'back']
const WAITING: Beat[] = ['far', 'mine', 'back']

function beat(shot: Shot, list: Beat[], elapsed: number, st: ReturnType<typeof useDuel.getState>) {
  const n = Math.floor(Math.max(0, elapsed) / BEAT_S)
  const e = dolly(elapsed - n * BEAT_S, BEAT_S)
  let kind = list[n % list.length]
  if ((kind === 'mine' && st.myHide === null) || (kind === 'aim' && st.myShot === null)) kind = 'back'
  shot.key = `sealed-${kind}-${n}`
  shot.cut = true
  shot.smooth = 0.7
  switch (kind) {
    case 'top':
      shot.pos.set(0, 10.6 - 2.4 * e, 3.6)
      shot.at.set(0, 0, 0.1)
      break
    case 'far':
    case 'near': {
      const side = kind === 'far' ? -1 : 1
      // From the other side of the line, so the whole row is in frame as the camera tracks past.
      const x = (n % 2 ? -1 : 1) * (-1.3 + 2.6 * e)
      shot.pos.set(x, 1.0, -side * 1.7)
      shot.at.set(x * 0.4, 0.85, side * COVER_Z)
      break
    }
    case 'aim': {
      const x = slotX(st.myShot!)
      shot.pos.set(x * 0.5, 1.3, 1.0 - 0.9 * e)
      shot.at.set(x, 0.72, -COVER_Z)
      break
    }
    case 'mine': {
      const x = slotX(st.myHide!)
      // From the middle of the platform's side, so the camera stays on the deck.
      const from = x > 0 ? -1 : 1
      shot.pos.set(x + from * 1.7, 1.1, STAND_Z + 0.75 - 0.25 * e)
      shot.at.set(x, 0.8, STAND_Z - 0.2)
      break
    }
    case 'back':
      shot.pos.lerpVectors(BACK_POS, BACK_NEAR, e)
      shot.at.copy(BACK_AT)
      break
  }
}

/** When you sealed this round (the waiting shots count from here). */
const mySeal = { key: '', at: 0 }

function DuelCamera() {
  useBroadcastCamera((shot, t) => {
    const st = useDuel.getState()
    const playing = st.finalists.includes(ME)
    const side = () => {
      shot.key = 'side'
      shot.pos.copy(SIDE_POS)
      shot.at.copy(SIDE_AT)
    }
    // The shoot-out as you live it: over your own finalist's shoulder, raised enough to see past
    // them to all three far covers, pushing in slowly as the paint crosses.
    const behind = () => {
      const x = st.myHide !== null ? slotX(st.myHide) : 0
      const aim = st.myShot !== null ? slotX(st.myShot) : 0
      const e = dolly(st.phase === 'reveal' ? fx.t : REVEAL_PUSH_S, REVEAL_PUSH_S)
      // Off the shoulder away from the shot, so the blaster arm and the paint stay in frame.
      const off = aim > x ? -0.75 : aim < x ? 0.75 : x > 0 ? -0.75 : 0.75
      shot.key = 'behind'
      shot.pos.set(x * 0.75 + off, 3.05 - 0.25 * e, STAND_Z + 3.9 - 0.7 * e)
      shot.at.set(x * 0.35 + aim * 0.3, 0.95, -0.6)
    }
    switch (st.phase) {
      case 'loading':
        shot.key = 'loading'
        shot.pos.set(Math.sin(t * 0.03) * 9, 5, Math.cos(t * 0.03) * 9)
        shot.at.set(0, 1, 0)
        shot.smooth = 0.2
        break
      case 'intro': {
        if (fx.t > 1.2 && fx.t < 9 && hostTalking()) {
          hostShot(shot, DUEL_HOST_AT, DUEL_HOST_YAW)
          break
        }
        // One continuous crane from the roof down to the side of the platform.
        shot.cut = fx.t > 1.2 // back from the host: a cut, not a swing
        const e = dolly(fx.t, 12)
        const a = 1.25 * (1 - e)
        const r = 12 - 4.7 * e
        shot.key = 'intro'
        shot.pos.set(Math.cos(a) * r, 10 - 6.7 * e, Math.sin(a) * r)
        shot.at.set(0, 0.95, 0)
        shot.smooth = 0.6
        break
      }
      case 'choosing': {
        // You've sealed and your opponent hasn't: watch them make up their mind.
        if (playing && st.locked[ME]) {
          const key = `${st.game}-${st.round}`
          if (mySeal.key !== key) {
            mySeal.key = key
            mySeal.at = performance.now() / 1000
          }
          beat(shot, WAITING, performance.now() / 1000 - mySeal.at, st)
          break
        }
        shot.key = 'back'
        shot.pos.copy(BACK_POS)
        shot.at.copy(BACK_AT)
        break
      }
      case 'stepping':
      case 'checking':
        beat(shot, playing ? SEALED_PLAYING : SEALED_WATCHING, st.phase === 'checking' ? STEP_S + fx.t : fx.t, st)
        break
      case 'reveal':
        // Both stand and fire. Playing: from behind your own finalist. Watching: from the side,
        // so both shots are in frame. Never late for this one.
        shot.cut = true
        shot.force = true
        if (playing) behind()
        else side()
        shot.smooth = 0.9
        break
      case 'results':
        if (st.champion !== null && fx.t < 2.6) crowdShot(shot, Math.PI * 0.85, t)
        else if (st.champion !== null) {
          // The prize-giving at centre stage, filmed from +X (the way the champion faces).
          shot.cut = true
          if (fx.t < CEREMONY.lifted - 0.35) {
            // Wide enough for the podium rising and the cup coming down to them.
            const e = dolly(fx.t - CEREMONY.cut, CEREMONY.lifted - CEREMONY.cut)
            shot.key = 'podium'
            shot.pos.set(6.9 - 0.8 * e, 2.9, 2.0 - 0.5 * e)
            shot.at.set(0, 0.8 + 0.35 * e, 0)
          } else {
            // Holding the cup: closer, from the front, then a slow arc out to take in the stage. Framed
            // so the podium sits above the controls at the bottom of the screen.
            const e = dolly(fx.t - CEREMONY.lifted, 18)
            const a = 0.42 - 0.95 * e
            const r = 5.0 + 2.6 * e
            shot.key = 'lift'
            shot.pos.set(Math.cos(a) * r, 2.3 + 1.3 * e, Math.sin(a) * r)
            shot.at.set(0, PODIUM_H + 0.7, 0)
          }
          shot.smooth = 1.2
        } else if (playing) behind()
        else side()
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
    if (st.champion !== null) {
      ctx.fillStyle = '#7fdcff'
      ctx.font = '600 34px "Barlow Condensed", sans-serif'
      ctx.fillText(st.champion === seat ? 'CHAMPION' : 'RUNNER-UP', x - 70, y + 46)
      return
    }
    // Lives are public: three hearts each.
    const lives = livesShown(st, seat)
    for (let l = 0; l < START_LIVES; l++) {
      heartPath(ctx, x - 44 + l * 56, y + 54, 22)
      ctx.fillStyle = l < lives ? HEART : 'rgba(255,255,255,0.12)'
      ctx.fill()
    }
  })
  ctx.font = '700 64px "Barlow Condensed", sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = '#ffd34d'
  ctx.fillText('VS', W / 2, y + 20)
}

const ENDING = {
  knockout: 'THREE HITS · KNOCKOUT',
  lives: `MORE LIVES AFTER ${ROUND_CAP} ROUNDS`,
  sudden: 'SUDDEN DEATH',
  coin: 'STILL LEVEL · THE ENCRYPTED COIN DECIDED',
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
      title(ctx, 'COVER DUEL', H * 0.36, 170, grad)
      subtitle(ctx, 'THE FINAL  ·  THREE COVERS  ·  THREE LIVES  ·  ONE SEALED SHOT A ROUND', H * 0.6, '#e8ecf4', 44)
      names(ctx, H * 0.8)
      break
    case 'choosing': {
      const left = Math.max(0, Math.ceil(st.phaseLength - fx.t))
      title(ctx, `0:${String(left).padStart(2, '0')}`, H * 0.2, 130, left <= 5 && time % 1 < 0.5 ? '#ff3d5a' : '#ffffff')
      const head = st.sudden ? 'SUDDEN DEATH' : st.round === BREAK_ROUND ? `ROUND ${st.round}  ·  A COVER IS DOWN` : `ROUND ${st.round} OF ${ROUND_CAP}`
      subtitle(ctx, `${head}  ·  HIDE AND AIM`, H * 0.4, st.sudden ? '#ff6b7a' : '#ffd34d', 44)
      names(ctx, H * 0.66)
      break
    }
    case 'stepping':
    case 'checking':
      cipher(ctx, time, 'SEALED', 'TWO HIDING PLACES  ·  TWO SHOTS  ·  NOBODY CAN LOOK')
      break
    case 'reveal': {
      const v = st.verdict!
      const k = performance.now() / 1000 - st.revealAt
      const [a, b] = st.finalists
      if (k < IMPACT_AT) {
        title(ctx, 'FIRE!', H * 0.32, 190, '#ffd34d')
        subtitle(ctx, 'BOTH MOVES DECRYPTED TOGETHER', H * 0.56, '#e8ecf4', 46)
      } else if (v.hit[a] && v.hit[b]) {
        title(ctx, 'BOTH HIT!', H * 0.32, 180, '#ff6b7a')
        subtitle(ctx, v.sudden ? 'NOTHING BETWEEN THEM · AGAIN' : 'A LIFE EACH', H * 0.56, '#e8ecf4', 46)
      } else if (v.hit[a] || v.hit[b]) {
        const struck = v.hit[a] ? a : b
        title(ctx, 'HIT!', H * 0.32, 190, '#8EE04A')
        subtitle(ctx, `${who(opponentOf(st, struck))} FOUND ${who(struck)}`, H * 0.56, '#e8ecf4', 46)
      } else {
        title(ctx, 'MISSED!', H * 0.32, 180, '#38e1ff')
        subtitle(ctx, 'TWO SHOTS  ·  TWO BARRICADES', H * 0.56, '#e8ecf4', 46)
      }
      names(ctx, H * 0.78)
      break
    }
    case 'results':
      if (st.champion !== null) {
        title(ctx, 'CHAMPION', H * 0.22, 140, grad)
        subtitle(ctx, `${who(st.champion)}  ·  ${ENDING[st.ending ?? 'knockout']}`, H * 0.42, '#8EE04A', 44)
        names(ctx, H * 0.66)
      } else {
        title(ctx, st.sudden ? 'SUDDEN DEATH' : `ROUND ${st.round} DONE`, H * 0.22, 120, st.sudden ? '#ff6b7a' : grad)
        const next = st.sudden
          ? 'NEXT ROUND WITH ONE HIT AND ONE MISS DECIDES IT'
          : st.round + 1 === BREAK_ROUND
            ? 'NEXT ROUND  ·  ONE COVER EACH COMES DOWN'
            : st.round < ROUND_CAP
              ? `${ROUND_CAP - st.round} TO GO`
              : ''
        subtitle(ctx, next, H * 0.42, '#ffd34d', 42)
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
        <SetFill host={DUEL_HOST_AT} />
        <Celebration />
        <Suspense fallback={null}>
          <Finalists />
          <Host position={DUEL_HOST_AT} yaw={DUEL_HOST_YAW} phaseSource="duel" />
          <Ready />
        </Suspense>
        <BroadcastPost vignette={0.9} />
      </Canvas>
      <DuelHud />
      <OnAir />
      <DuelShow />
    </div>
  )
}
