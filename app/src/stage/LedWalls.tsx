import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useFBO } from '@react-three/drei'
import * as THREE from 'three'
import { drawGlyph } from '../scene/jumbler/seats'
import { fx } from './fx'
import { CAST, ESCALATE_ROUND, ME, TILE_COUNT, useRound } from './trapdoor/round'

export const W = 1536
export const H = 576
const HEX = '0123456789abcdef'

export function hexLine(n: number, seed: number) {
  let s = ''
  for (let i = 0; i < n; i++) s += HEX[((Math.floor(Math.abs(Math.sin((seed + i) * 12.9898)) * 43758.5453) % 16) + 16) % 16]
  return s
}

export function glyphRow(ctx: CanvasRenderingContext2D, y: number, size: number, state: (seat: number) => 'dim' | 'lit' | 'out') {
  const gap = size * 1.35
  const x0 = W / 2 - (gap * 7) / 2 - size / 2
  CAST.forEach((c, s) => {
    const st = state(s)
    ctx.save()
    ctx.translate(x0 + s * gap, y)
    ctx.fillStyle = st === 'lit' ? c.color : st === 'out' ? '#3a1218' : '#2a2f3a'
    ctx.shadowColor = st === 'lit' ? c.color : 'transparent'
    ctx.shadowBlur = st === 'lit' ? 24 : 0
    drawGlyph(ctx, c.glyph, size)
    ctx.fill()
    if (st === 'out') {
      ctx.strokeStyle = '#ff2d3d'
      ctx.lineWidth = 8
      ctx.beginPath()
      ctx.moveTo(size * 0.15, size * 0.15)
      ctx.lineTo(size * 0.85, size * 0.85)
      ctx.stroke()
    }
    if (s === ME) {
      ctx.fillStyle = '#ffffff'
      ctx.font = `700 ${size * 0.26}px "Barlow Condensed", sans-serif`
      ctx.textAlign = 'center'
      ctx.fillText('YOU', size / 2, size + size * 0.3)
    }
    ctx.restore()
  })
}

export function title(ctx: CanvasRenderingContext2D, text: string, y: number, px: number, fill: string | CanvasGradient) {
  ctx.font = `${px}px Anton, "Barlow Condensed", Impact, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = fill
  ctx.fillText(text, W / 2, y)
}

export function subtitle(ctx: CanvasRenderingContext2D, text: string, y: number, color = '#9aa3b5', px = 40) {
  ctx.font = `600 ${px}px "Barlow Condensed", sans-serif`
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text.split('').join(String.fromCharCode(8202)), W / 2, y)
}

export function brandGradient(ctx: CanvasRenderingContext2D) {
  const grad = ctx.createLinearGradient(W * 0.2, 0, W * 0.8, 0)
  grad.addColorStop(0, '#ffd34d')
  grad.addColorStop(0.55, '#ff3d8b')
  grad.addColorStop(1, '#38e1ff')
  return grad
}

/** Scrolling ciphertext under a glitching headline: something exists, nobody can read it. */
export function cipher(ctx: CanvasRenderingContext2D, time: number, head: string, line: string) {
  ctx.font = '500 26px ui-monospace, Menlo, monospace'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  for (let r = 0; r < 20; r++) {
    const seed = Math.floor(time * 6) + r * 97
    ctx.fillStyle = `rgba(56, 225, 255, ${0.08 + (0.12 * ((r * 7) % 5)) / 5})`
    ctx.fillText('0x' + hexLine(110, seed), -((time * 40 + r * 31) % 60), r * 29)
  }
  const glitch = Math.random() < 0.06 ? (Math.random() - 0.5) * 24 : 0
  ctx.save()
  ctx.translate(glitch, 0)
  ctx.shadowColor = '#38e1ff'
  ctx.shadowBlur = 40
  title(ctx, head, H * 0.45, 200, '#bff4ff')
  ctx.restore()
  subtitle(ctx, line, H * 0.78, '#7fdcff', 42)
}

export type LedDraw = (ctx: CanvasRenderingContext2D, time: number) => void

function draw(ctx: CanvasRenderingContext2D, time: number) {
  const st = useRound.getState()
  ctx.fillStyle = '#04050a'
  ctx.fillRect(0, 0, W, H)
  ctx.shadowBlur = 0

  const grad = ctx.createLinearGradient(W * 0.2, 0, W * 0.8, 0)
  grad.addColorStop(0, '#ffd34d')
  grad.addColorStop(0.55, '#ff3d8b')
  grad.addColorStop(1, '#38e1ff')

  const sub = (text: string, y: number, color = '#9aa3b5', px = 40) => subtitle(ctx, text, y, color, px)

  switch (st.phase) {
    case 'loading':
    case 'intro':
      title(ctx, 'JUMBLE GAMES', H * 0.4, 190, grad)
      sub(`ROUND ${st.round}  ·  TRAPDOOR FLOOR`, H * 0.74, '#e8ecf4', 54)
      break
    case 'choosing': {
      const left = Math.max(0, Math.ceil(st.phaseLength - fx.t))
      title(ctx, `0:${String(left).padStart(2, '0')}`, H * 0.3, 170, left <= 5 && time % 1 < 0.5 ? '#ff3d5a' : '#ffffff')
      sub(
        `ROUND ${st.round}  ·  ${TILE_COUNT - st.holes.size} TILES IN PLAY  ·  ${st.round >= ESCALATE_ROUND ? 'NEW TRAPDOORS: 1 TILE IN 4' : 'NEW TRAPDOORS: 1 TILE IN 8'}`,
        H * 0.56,
        '#ffd34d',
        44,
      )
      glyphRow(ctx, H * 0.68, 96, (s) => (!st.inRound[s] ? 'out' : st.sealed[s] ? 'lit' : 'dim'))
      break
    }
    case 'stepping':
    case 'blackout': {
      cipher(ctx, time, 'ENCRYPTED', 'THE FLOOR IS DECIDED  ·  NOBODY CAN SEE IT')
      break
    }
    case 'reveal': {
      if (pitCamOn()) {
        ctx.fillStyle = '#ff2030'
        ctx.beginPath()
        ctx.arc(W * 0.3, H * 0.42, 26, 0, Math.PI * 2)
        if (time % 1 < 0.6) ctx.fill()
        title(ctx, 'PIT CAM · LIVE', H * 0.42, 150, '#ffffff')
        sub('DOWN THE WELL', H * 0.72, '#ff8a95', 48)
        break
      }
      title(ctx, 'REVEAL', H * 0.3, 170, '#ffffff')
      const shown = new Set(st.revealOrder.slice(0, st.revealed))
      glyphRow(ctx, H * 0.55, 110, (s) => (!st.inRound[s] ? 'out' : !shown.has(s) ? 'dim' : st.survived[s] ? 'lit' : 'out'))
      break
    }
    case 'rescue': {
      const n = st.rescued.length
      title(ctx, 'SECOND CHANCE WHEEL', H * 0.3, 150, grad)
      sub(`${n} PLACE${n > 1 ? 'S' : ''}  ·  ZAMA ENCRYPTED RANDOMNESS`, H * 0.53, '#ffd34d', 44)
      const fallers = new Set(st.revealOrder.filter((s) => st.inRound[s] && !st.survived[s]))
      glyphRow(ctx, H * 0.7, 96, (s) =>
        st.rescued.indexOf(s) >= 0 && st.rescued.indexOf(s) < st.spun ? 'lit' : fallers.has(s) && !st.dropped ? 'dim' : st.inRound[s] && st.survived[s] ? 'lit' : 'out',
      )
      break
    }
    case 'results': {
      if (st.advancing) {
        const through = st.advancing.includes(ME)
        title(ctx, `${st.advancing.length} GO THROUGH`, H * 0.3, 170, grad)
        sub(through ? 'YOU ARE THROUGH TO GAME 2  ·  HIDDEN PATH' : 'YOUR TOURNAMENT ENDS HERE', H * 0.53, through ? '#8EE04A' : '#ff6b7a', 46)
        glyphRow(ctx, H * 0.66, 96, (s) => (st.advancing!.includes(s) ? 'lit' : 'out'))
        break
      }
      const n = st.alive.filter(Boolean).length
      title(ctx, `${n} STILL STANDING`, H * 0.3, 160, grad)
      sub(st.alive[ME] ? `YOU SURVIVED  ·  ROUND ${st.round + 1} NEXT` : `ROUND ${st.round + 1} NEXT  ·  THE HOLES STAY OPEN`, H * 0.53, st.alive[ME] ? '#8EE04A' : '#ff8a95', 46)
      glyphRow(ctx, H * 0.66, 96, (s) => (st.alive[s] ? 'lit' : 'out'))
      break
    }
  }
}

const pitCamOn = () => performance.now() < fx.pitCamUntil

function Screen({
  position,
  rotation,
  size,
  feed,
}: {
  position: [number, number, number]
  rotation: number
  size: [number, number]
  feed?: THREE.Texture
}) {
  const mat = useRef<THREE.MeshBasicMaterial>(null)
  const canvasTex = useLedTexture()
  useFrame(() => {
    if (!mat.current || !feed) return
    const want = pitCamOn() ? feed : canvasTex
    if (mat.current.map !== want) mat.current.map = want
  })
  return (
    <group position={position} rotation-y={rotation} userData={{ ledScreen: true }}>
      <mesh position={[0, 0, -0.15]}>
        <boxGeometry args={[size[0] + 0.5, size[1] + 0.5, 0.25]} />
        <meshStandardMaterial color="#14161d" metalness={0.7} roughness={0.4} />
      </mesh>
      <mesh>
        <planeGeometry args={size} />
        {/* Brighter than paper white: the screens are light sources (HDR), so their text blooms. */}
        <meshBasicMaterial ref={mat} map={canvasTex} color={[1.35, 1.35, 1.35]} toneMapped={false} />
      </mesh>
    </group>
  )
}

let shared: { tex: THREE.CanvasTexture; ctx: CanvasRenderingContext2D } | null = null
function useLedTexture() {
  return useMemo(() => {
    if (!shared) {
      const canvas = document.createElement('canvas')
      canvas.width = W
      canvas.height = H
      const tex = new THREE.CanvasTexture(canvas)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 4
      shared = { tex, ctx: canvas.getContext('2d')! }
    }
    return shared.tex
  }, [])
}

/** A camera at the bottom of the shaft looking up, rendered into the main LED wall. */
function usePitCam() {
  const fbo = useFBO(768, 288, { samples: 0 })
  const cam = useMemo(() => {
    const c = new THREE.PerspectiveCamera(62, 768 / 288, 0.1, 40)
    c.position.set(0, -13.2, 3.4)
    c.lookAt(0, -3, -0.6)
    return c
  }, [])
  useFrame(({ gl, scene }) => {
    if (!pitCamOn()) return
    const hidden: THREE.Object3D[] = []
    scene.traverse((o) => {
      if (o.userData.ledScreen && o.visible) {
        o.visible = false
        hidden.push(o)
      }
    })
    const fog = scene.fog
    scene.fog = null
    gl.setRenderTarget(fbo)
    gl.clear()
    gl.render(scene, cam)
    gl.setRenderTarget(null)
    scene.fog = fog
    hidden.forEach((o) => (o.visible = true))
  })
  return fbo.texture
}

function ctx0(ctx: CanvasRenderingContext2D) {
  ctx.shadowBlur = 0
  ctx.globalAlpha = 1
}

export function LedWalls({ draw: custom }: { draw?: LedDraw }) {
  const last = useRef(0)
  const tex = useLedTexture()
  const feed = usePitCam()
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (t - last.current < 1 / 20 || !shared) return
    last.current = t
    ctx0(shared.ctx)
    ;(custom ?? draw)(shared.ctx, t)
    tex.needsUpdate = true
  })
  return (
    <>
      <Screen position={[0, 9.5, -15.5]} rotation={0} size={[20, 7.5]} feed={feed} />
      <Screen position={[-14.5, 8.5, -6]} rotation={0.95} size={[10, 3.75]} />
      <Screen position={[14.5, 8.5, -6]} rotation={-0.95} size={[10, 3.75]} />
    </>
  )
}
