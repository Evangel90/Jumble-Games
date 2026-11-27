import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { fx, flash } from '../fx'
import { standingOn } from './Cast'
import { CAST, COLS, FRONT_Z, LEDGE_Z, ME, PITCH, ROWS, TILE_COUNT, TILE_SIZE, tileCenter, useRound } from './round'

const PIT_DEPTH = 16
const FLOOR_W = COLS * PITCH + 0.3
const FLOOR_D = ROWS * PITCH + 0.3
const GRID = new THREE.Color('#7f9cff')

function Tile({ index }: { index: number }) {
  const [x, , z] = tileCenter(index)
  const hinge = useRef<THREE.Group>(null)
  const glow = useRef<THREE.MeshStandardMaterial>(null)
  const litAt = useRef<number | null>(null)
  const claimAt = useRef<number | null>(null)
  const tmp = useMemo(() => new THREE.Color(), [])

  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const t = clock.elapsedTime
    const st = useRound.getState()
    const mine = st.myPick === index
    const myColor = CAST[ME].color
    let color: THREE.Color | string = GRID
    let power = 0.03 + 0.14 * fx.light
    let open = 0

    // Which seat (if any) is publicly known to stand here.
    const shownUpTo = st.phase === 'reveal' || st.phase === 'rescue' || (st.phase === 'results' && !st.advancing) ? st.revealed : 0
    const shown = st.revealOrder.slice(0, shownUpTo)
    const survivorHere = shown.find((s) => st.survived[s] && st.picks[s] === index)
    // Every faller's trapdoor opens, and stays open for the rest of Game 1 (D27).
    const fallerHere = shown.find((s) => !st.survived[s] && st.picks[s] === index)
    // Below 4 (D30): fallers' trapdoors stay shut while the wheel decides.
    const wheelIdx = fallerHere === undefined ? -1 : st.rescued.indexOf(fallerHere)
    const held = fallerHere !== undefined && st.hold && (!st.dropped || wheelIdx >= 0)
    const saved = held && wheelIdx >= 0 && wheelIdx < st.spun
    const fellHere = st.holes.has(index) || (fallerHere !== undefined && !held)

    // Whose pick this tile is, if they're standing on it (same rule for every player).
    const beforeVerdict = st.phase === 'choosing' || st.phase === 'stepping' || st.phase === 'blackout'
    const owner = !beforeVerdict
      ? -1
      : mine && standingOn[ME] === index
        ? ME
        : st.botPlan.findIndex((b, s) => st.committed[s] && b === index && standingOn[s] === index)

    if (saved) {
      color = '#ffd34d'
      power = 2.2 + 0.4 * Math.sin(t * 3)
    } else if (held) {
      // Armed: red, pulsing, rattling on its hinge.
      color = '#ff2030'
      power = 1.2 + 0.9 * Math.max(0, Math.sin(t * 9))
      open = 0.025 * (1 + Math.sin(t * 31))
    } else if (fellHere) {
      color = '#ff2030'
      power = 0.6
      open = 1
    } else if (owner !== -1) {
      // A pick (yours or anyone's), lit in its owner's colour once they're standing on it.
      if (claimAt.current === null) claimAt.current = t
      color = CAST[owner].color
      power = (st.phase === 'choosing' ? 0.95 : 0.45) + 1.6 * Math.exp(-(t - claimAt.current) * 4)
    } else if (survivorHere !== undefined) {
      if (litAt.current === null) {
        litAt.current = t
        flash(0.35)
      }
      color = CAST[survivorHere].color
      power = 2.6 + 4 * Math.exp(-(t - litAt.current) * 3)
    } else if (st.phase === 'choosing' && st.hover === index && !mine) {
      color = myColor
      power = 0.5
    }
    if (st.phase === 'choosing' || st.phase === 'intro') litAt.current = null
    if (owner === -1) claimAt.current = null

    if (glow.current) {
      tmp.set(color as THREE.ColorRepresentation)
      glow.current.emissive.copy(tmp)
      glow.current.emissiveIntensity = power
    }
    if (hinge.current) {
      const target = open * 1.85
      hinge.current.rotation.x += (target - hinge.current.rotation.x) * (1 - Math.exp(-dt * (open > 0.5 ? 14 : open > 0 ? 30 : 4)))
    }
  })

  const interactive = (e: { stopPropagation: () => void }) => {
    e.stopPropagation()
    const st = useRound.getState()
    return (
      st.phase === 'choosing' &&
      st.inRound[ME] &&
      !st.holes.has(index) &&
      !(st.online && (st.sending || st.picks[ME] >= 0)) &&
      !st.botPlan.some((b, s) => st.committed[s] && st.isBot[s] && s !== ME && b === index)
    )
  }

  return (
    // Hinge on the far edge so the front swings down into the pit.
    <group ref={hinge} position={[x, 0, z - TILE_SIZE / 2]}>
      <group position={[0, 0, TILE_SIZE / 2]}>
        <mesh
          position={[0, -0.08, 0]}
          castShadow
          receiveShadow
          onPointerOver={(e) => {
            if (interactive(e)) {
              useRound.getState().setHover(index)
              document.body.style.cursor = 'pointer'
            }
          }}
          onPointerOut={() => {
            useRound.getState().setHover(null)
            document.body.style.cursor = ''
          }}
          onClick={(e) => interactive(e) && useRound.getState().pick(index)}
        >
          <boxGeometry args={[TILE_SIZE, 0.16, TILE_SIZE]} />
          <meshStandardMaterial color="#0e1118" metalness={0.55} roughness={0.28} />
        </mesh>
        <mesh position={[0, 0.003, 0]} rotation-x={-Math.PI / 2}>
          <planeGeometry args={[TILE_SIZE * 0.86, TILE_SIZE * 0.86]} />
          <meshStandardMaterial ref={glow} color="#000000" roughness={0.35} metalness={0.2} toneMapped={false} />
        </mesh>
      </group>
    </group>
  )
}

function ShaftBands() {
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false }), [])
  useFrame(() => {
    const p = 0.35 + fx.pit * 1.6
    mat.color.setRGB(1.0 * p, 0.12 * p, 0.2 * p)
  })
  const levels = Array.from({ length: 6 }, (_, i) => -1.6 - i * 2.3)
  const w = FLOOR_W - 0.02
  const d = FLOOR_D - 0.02
  const bands: [number, number, number, number, number][] = [
    [0, -d / 2, w, 0.06, 0.02],
    [0, d / 2, w, 0.06, 0.02],
    [-w / 2, 0, 0.02, 0.06, d],
    [w / 2, 0, 0.02, 0.06, d],
  ]
  return (
    <group>
      {levels.map((y) =>
        bands.map(([x, z, bw, bh, bd], i) => (
          <mesh key={`${y}-${i}`} position={[x, y, z]} material={mat}>
            <boxGeometry args={[bw, bh, bd]} />
          </mesh>
        )),
      )}
    </group>
  )
}

function Pit() {
  const glow = useRef<THREE.MeshBasicMaterial>(null)
  const light = useRef<THREE.PointLight>(null)
  useFrame(() => {
    const p = fx.pit
    glow.current?.color.setRGB(3.2 * p, 0.15 * p, 0.2 * p)
    if (light.current) light.current.intensity = 260 * p
  })
  return (
    <group>
      <mesh position={[0, -PIT_DEPTH / 2 - 0.2, 0]}>
        <boxGeometry args={[FLOOR_W, PIT_DEPTH, FLOOR_D]} />
        <meshStandardMaterial color="#090a0f" roughness={0.95} side={THREE.BackSide} />
      </mesh>
      <mesh position={[0, -PIT_DEPTH + 0.1, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[FLOOR_W, FLOOR_D]} />
        <meshBasicMaterial ref={glow} toneMapped={false} />
      </mesh>
      <pointLight ref={light} position={[0, -PIT_DEPTH * 0.55, 0]} color="#ff2a3a" distance={24} decay={1.6} />
      <ShaftBands />
    </group>
  )
}

/** LED trim strips: the broadcast "outline" of the set. Dim with the lights. */
function Trim({ position, size }: { position: [number, number, number]; size: [number, number, number] }) {
  const mat = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(() => {
    const l = 0.15 + 2.2 * fx.light
    mat.current?.color.setRGB(0.22 * l, 0.88 * l, 1.0 * l)
  })
  return (
    <mesh position={position}>
      <boxGeometry args={size} />
      <meshBasicMaterial ref={mat} toneMapped={false} />
    </mesh>
  )
}

function Frame() {
  const hw = FLOOR_W / 2
  const hd = FLOOR_D / 2
  const rail = 0.35
  return (
    <group>
      {/* Side rails along the tile field */}
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[s * (hw + rail / 2), -0.25, 0]} receiveShadow>
            <boxGeometry args={[rail, 0.5, FLOOR_D + rail * 2]} />
            <meshStandardMaterial color="#141720" metalness={0.7} roughness={0.35} />
          </mesh>
          <Trim position={[s * (hw + rail / 2), 0.01, 0]} size={[0.05, 0.02, FLOOR_D + rail * 2]} />
        </group>
      ))}
      <mesh position={[0, -0.25, -hd - rail / 2]} receiveShadow>
        <boxGeometry args={[FLOOR_W + rail * 2, 0.5, rail]} />
        <meshStandardMaterial color="#141720" metalness={0.7} roughness={0.35} />
      </mesh>
      <Trim position={[0, 0.01, -hd - rail / 2]} size={[FLOOR_W + rail * 2, 0.02, 0.05]} />
      {/* Start ledge */}
      <mesh position={[0, -0.3, LEDGE_Z]} receiveShadow castShadow>
        <boxGeometry args={[9.2, 0.6, 2.3]} />
        <meshStandardMaterial color="#181b24" metalness={0.6} roughness={0.4} />
      </mesh>
      <Trim position={[0, -0.05, LEDGE_Z + 1.16]} size={[9.2, 0.05, 0.02]} />
      <Trim position={[0, 0.005, FRONT_Z + PITCH / 2 + 0.05]} size={[9.2, 0.02, 0.06]} />
    </group>
  )
}

export function HostPodium({ position }: { position: [number, number, number] }) {
  const ring = useRef<THREE.MeshBasicMaterial>(null)
  const button = useRef<THREE.MeshStandardMaterial>(null)
  useFrame(({ clock }) => {
    const st = useRound.getState()
    const l = 0.3 + 2 * fx.light
    ring.current?.color.setRGB(1.0 * l, 0.24 * l, 0.55 * l)
    if (button.current) {
      const armed = st.phase === 'choosing'
      button.current.emissiveIntensity = armed ? 1.5 + Math.sin(clock.elapsedTime * 6) : st.phase === 'stepping' ? 4 : 0.3
    }
  })
  return (
    <group position={position}>
      <mesh position={[0, 0.6, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[1.05, 1.2, 1.2, 48]} />
        <meshStandardMaterial color="#151821" metalness={0.75} roughness={0.3} />
      </mesh>
      <mesh position={[0, 1.15, 0]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[1.08, 0.035, 8, 96]} />
        <meshBasicMaterial ref={ring} toneMapped={false} />
      </mesh>
      {/* Lock button on a stand */}
      <group position={[0.45, 1.2, 0.45]}>
        <mesh position={[0, 0.45, 0]} castShadow>
          <cylinderGeometry args={[0.08, 0.12, 0.9, 16]} />
          <meshStandardMaterial color="#1d2029" metalness={0.8} roughness={0.3} />
        </mesh>
        <mesh position={[0, 0.94, 0]}>
          <sphereGeometry args={[0.13, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial ref={button} color="#ff2d55" emissive="#ff2d55" toneMapped={false} />
        </mesh>
      </group>
    </group>
  )
}

export function TrapdoorFloor() {
  return (
    <group>
      {Array.from({ length: TILE_COUNT }, (_, i) => (
        <Tile key={i} index={i} />
      ))}
      <Frame />
      <Pit />
    </group>
  )
}
