import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { duelFace, useFace } from '../faces'
import { applyPose, findBones, type PoseLayer } from '../../scene/characters/pose'
import { useCharacter, type ClipId } from '../../scene/characters/useCharacter'
import { drawGlyph } from '../../scene/jumbler/seats'
import { flash, fx } from '../fx'
import { CAST, ME } from '../trapdoor/round'
import { START_MARBLES, TRANSFER_AT, VERDICT_AT, display, useDuel, type Call } from './duel'

/**
 * The final's set: a glass table under one spotlight. Each finalist has a jar (their pouch),
 * a vault (where the hider seals marbles) and two call buttons. Side +1 is the near side
 * (finalists[0], you when you're in it), −1 the far side.
 */
export const TABLE_Y = 0.98
export const TABLE_HW = 1.25
export const TABLE_HD = 1.55
export const STAND_Z = 2.0
const MARBLE_R = 0.045
const TOTAL = START_MARBLES * 2

export const sideOf = (seat: number) => (useDuel.getState().finalists[0] === seat ? 1 : -1)
export const jarAt = (s: number) => new THREE.Vector3(s * 0.78, TABLE_Y, s * 1.02)
export const vaultAt = (s: number) => new THREE.Vector3(0, TABLE_Y, s * 0.92)
const buttonAt = (s: number, call: Call) => new THREE.Vector3(-s * (call === 'odd' ? 0.88 : 0.52), TABLE_Y, s * 1.22)
/** Faces of the finalists, for the camera. */
export const faceAt = (s: number) => new THREE.Vector3(0, 1.58, s * STAND_Z)

const now = () => performance.now() / 1000
const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k))

function canvasTex(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return { canvas, ctx: canvas.getContext('2d')!, tex }
}

// ---- the table and stage ------------------------------------------------------------------
function Table() {
  const edge = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(() => {
    if (edge.current) edge.current.color.setRGB(0.25 + 0.5 * fx.light, 0.7 + 0.4 * fx.light, 1.4)
  })
  const w = TABLE_HW * 2
  const d = TABLE_HD * 2
  return (
    <group>
      {/* Glass top with a lit rim. */}
      <mesh position={[0, TABLE_Y - 0.025, 0]} receiveShadow>
        <boxGeometry args={[w, 0.05, d]} />
        <meshPhysicalMaterial color="#0d1a2c" metalness={0.2} roughness={0.38} transparent opacity={0.62} />
      </mesh>
      {[-1, 1].map((sx) => (
        <mesh key={`x${sx}`} position={[(sx * w) / 2, TABLE_Y - 0.025, 0]}>
          <boxGeometry args={[0.02, 0.055, d]} />
          <meshBasicMaterial ref={sx === 1 ? edge : undefined} color="#5fd8ff" toneMapped={false} />
        </mesh>
      ))}
      {[-1, 1].map((sz) => (
        <mesh key={`z${sz}`} position={[0, TABLE_Y - 0.025, (sz * d) / 2]}>
          <boxGeometry args={[w, 0.055, 0.02]} />
          <meshBasicMaterial color="#5fd8ff" toneMapped={false} />
        </mesh>
      ))}
      {/* Centre line: the two halves of the duel. */}
      <mesh position={[0, TABLE_Y + 0.002, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[w * 0.94, 0.012]} />
        <meshBasicMaterial color="#ffd34d" toneMapped={false} transparent opacity={0.7} />
      </mesh>
      {/* Pedestal. */}
      <mesh position={[0, TABLE_Y / 2 - 0.05, 0]} castShadow>
        <cylinderGeometry args={[0.32, 0.55, TABLE_Y - 0.1, 6]} />
        <meshStandardMaterial color="#14161f" metalness={0.85} roughness={0.3} />
      </mesh>
      <mesh position={[0, TABLE_Y * 0.62, 0]}>
        <cylinderGeometry args={[0.4, 0.4, 0.025, 6]} />
        <meshBasicMaterial color="#38e1ff" toneMapped={false} />
      </mesh>
    </group>
  )
}

function Platform() {
  const ring = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(({ clock }) => {
    if (!ring.current) return
    const st = useDuel.getState()
    const dark = st.phase === 'stepping' || st.phase === 'checking'
    const pulse = dark ? 0.5 + 0.5 * Math.sin(clock.elapsedTime * 3) : 1
    ring.current.color.setRGB(1.6 * pulse, 0.9 * pulse, 0.25 * pulse)
  })
  return (
    <group>
      <mesh position={[0, -0.16, 0]} receiveShadow>
        <cylinderGeometry args={[4.3, 4.6, 0.32, 64]} />
        <meshStandardMaterial color="#0d0f16" metalness={0.7} roughness={0.35} />
      </mesh>
      <mesh position={[0, 0.002, 0]} rotation-x={-Math.PI / 2} receiveShadow>
        <ringGeometry args={[3.0, 4.25, 64]} />
        <meshStandardMaterial color="#151822" metalness={0.6} roughness={0.25} />
      </mesh>
      <mesh position={[0, 0.004, 0]} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[4.2, 4.3, 96]} />
        <meshBasicMaterial ref={ring} color="#ffb020" toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.004, 0]} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[2.95, 3.0, 96]} />
        <meshBasicMaterial color="#38e1ff" toneMapped={false} transparent opacity={0.5} />
      </mesh>
      {/* The arena floor around the stage. */}
      <mesh position={[0, -0.6, 0]} rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[17.2, 64]} />
        <meshStandardMaterial color="#0b0d13" metalness={0.6} roughness={0.32} />
      </mesh>
    </group>
  )
}

// ---- vaults ---------------------------------------------------------------------------------
const VW = 0.56
const VD = 0.3
const VH = 0.13
const steel = new THREE.MeshStandardMaterial({ color: '#2a2f3d', metalness: 0.9, roughness: 0.28 })

function Vault({ seat, side }: { seat: number; side: number }) {
  const lid = useRef<THREE.Group>(null)
  const seam = useRef<THREE.MeshBasicMaterial>(null)
  const lidOpen = useRef(0)
  const at = useMemo(() => vaultAt(side), [side])
  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const st = useDuel.getState()
    const d = display(st)
    const mineOpen = seat === ME && st.hider === ME && st.phase === 'choosing' && !st.locked[ME]
    const want = st.phase === 'reveal' ? d.open[seat] : mineOpen ? 1 : 0
    lidOpen.current += (want - lidOpen.current) * (1 - Math.exp(-dt * 9))
    if (lid.current) lid.current.rotation.x = -side * lidOpen.current * 1.95
    if (!seam.current) return
    // Seam light: dim idle, cyan once sealed, pulsing while the chain works, then the verdict.
    const isHider = st.hider === seat
    const sealed = isHider && st.locked[seat] && (st.phase === 'choosing' || st.phase === 'stepping' || st.phase === 'checking')
    const v = st.verdict
    const k = now() - st.revealAt
    if (st.phase === 'reveal' && v && v.hider === seat && k >= VERDICT_AT) {
      // From the hider's side: green when the guess was wrong (they keep and win).
      if (v.right) seam.current.color.setRGB(2.2, 0.35, 0.5)
      else seam.current.color.setRGB(0.5, 2.2, 0.4)
    } else if (sealed) {
      const p = st.phase === 'checking' ? 0.55 + 0.45 * Math.sin(clock.elapsedTime * 6) : 1
      seam.current.color.setRGB(0.2 * p, 1.6 * p, 2.2 * p)
    } else if (isHider && st.phase === 'choosing') {
      const p = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 2.5)
      seam.current.color.setRGB(1.4 * p + 0.2, 1.0 * p + 0.15, 0.2)
    } else seam.current.color.setRGB(0.12, 0.14, 0.2)
  })
  const wall = 0.022
  return (
    <group position={at}>
      <mesh position={[0, 0.012, 0]} material={steel} receiveShadow castShadow>
        <boxGeometry args={[VW, 0.024, VD]} />
      </mesh>
      {/* Felt tray so the marbles read. */}
      <mesh position={[0, 0.025, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[VW - 0.05, VD - 0.05]} />
        <meshStandardMaterial color="#3a0f24" emissive={CAST[seat].color} emissiveIntensity={0.12} roughness={0.95} />
      </mesh>
      {[-1, 1].map((sx) => (
        <mesh key={`w${sx}`} position={[(sx * (VW - wall)) / 2, VH / 2, 0]} material={steel} castShadow>
          <boxGeometry args={[wall, VH, VD]} />
        </mesh>
      ))}
      {[-1, 1].map((sz) => (
        <mesh key={`d${sz}`} position={[0, VH / 2, (sz * (VD - wall)) / 2]} material={steel} castShadow>
          <boxGeometry args={[VW, VH, wall]} />
        </mesh>
      ))}
      {/* Lid, hinged on the far edge from its owner. */}
      <group ref={lid} position={[0, VH, -side * (VD / 2)]}>
        <mesh position={[0, 0.013, side * (VD / 2 + 0.005)]} material={steel} castShadow>
          <boxGeometry args={[VW + 0.02, 0.026, VD + 0.02]} />
        </mesh>
        <mesh position={[0, 0.027, side * (VD / 2 + 0.005)]} rotation-x={-Math.PI / 2}>
          <planeGeometry args={[VW * 0.5, 0.02]} />
          <meshBasicMaterial color="#ffd34d" toneMapped={false} transparent opacity={0.8} />
        </mesh>
      </group>
      {/* Seam light around the rim. */}
      <mesh position={[0, VH + 0.001, 0]} rotation-x={-Math.PI / 2} scale={[(VW / 2 + 0.012) / 0.2135, (VD / 2 + 0.012) / 0.2135, 1]}>
        <ringGeometry args={[0.3, 0.309, 4, 1, Math.PI / 4]} />
        <meshBasicMaterial ref={seam} color="#223" toneMapped={false} />
      </mesh>
    </group>
  )
}

// ---- jars ---------------------------------------------------------------------------------
const JAR_R = 0.19
const JAR_H = 0.36

function labelTexture() {
  return canvasTex(256, 128)
}

function Jar({ seat, side }: { seat: number; side: number }) {
  const at = useMemo(() => jarAt(side), [side])
  const label = useMemo(labelTexture, [])
  const last = useRef('')
  const glass = useRef<THREE.MeshPhysicalMaterial>(null)
  useFrame(() => {
    const st = useDuel.getState()
    const visible = seat === ME
    if (glass.current) {
      glass.current.opacity = visible ? 0.22 : 0.88
      glass.current.roughness = visible ? 0.05 : 0.9
    }
    const n = display(st).jar[seat] ?? 0
    const text = visible ? String(n) : '?'
    if (text === last.current) return
    last.current = text
    const { ctx, canvas, tex } = label
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.font = '700 96px "Barlow Condensed", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.shadowColor = CAST[seat].color
    ctx.shadowBlur = 18
    ctx.fillStyle = '#ffffff'
    ctx.fillText(text, 128, 68)
    tex.needsUpdate = true
  })
  return (
    <group position={at}>
      <mesh position={[0, JAR_H / 2, 0]}>
        <cylinderGeometry args={[JAR_R, JAR_R * 0.92, JAR_H, 32, 1, true]} />
        <meshPhysicalMaterial
          ref={glass}
          color={seat === ME ? '#cfe8ff' : '#b8c2d8'}
          metalness={0}
          roughness={0.05}
          transparent
          opacity={0.22}
          side={THREE.DoubleSide}
          clearcoat={1}
          depthWrite={false}
        />
      </mesh>
      <mesh position={[0, 0.012, 0]}>
        <cylinderGeometry args={[JAR_R * 0.95, JAR_R * 0.95, 0.024, 32]} />
        <meshStandardMaterial color={CAST[seat].color} emissive={CAST[seat].color} emissiveIntensity={0.6} metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[0, JAR_H, 0]} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[JAR_R - 0.012, JAR_R + 0.008, 32]} />
        <meshBasicMaterial color={CAST[seat].color} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      <sprite position={[0, JAR_H + 0.2, 0]} scale={[0.36, 0.18, 1]}>
        <spriteMaterial map={label.tex} transparent toneMapped={false} depthWrite={false} />
      </sprite>
    </group>
  )
}

// ---- call buttons -------------------------------------------------------------------------
function CallButton({ seat, side, call }: { seat: number; side: number; call: Call }) {
  const at = useMemo(() => buttonAt(side, call), [side, call])
  const cap = useRef<THREE.Mesh>(null)
  const mat = useRef<THREE.MeshStandardMaterial>(null)
  const tex = useMemo(() => {
    const t = canvasTex(256, 256)
    t.ctx.font = '700 92px "Barlow Condensed", sans-serif'
    t.ctx.textAlign = 'center'
    t.ctx.textBaseline = 'middle'
    t.ctx.fillStyle = '#0a0b10'
    t.ctx.fillText(call.toUpperCase(), 128, 132)
    t.tex.needsUpdate = true
    return t.tex
  }, [call])
  useFrame(({ clock }) => {
    const st = useDuel.getState()
    const guessing = st.guesser === seat && (st.phase === 'choosing' || st.phase === 'stepping' || st.phase === 'checking')
    // Only you see your own choice; the other side's buttons stay neutral.
    const chosen = seat === ME && st.myCall === call
    const pressed = chosen && st.locked[ME]
    const shown = st.phase === 'reveal' && st.verdict?.guesser === seat && st.verdict.call === call && now() - st.revealAt >= VERDICT_AT - 0.4
    if (cap.current) cap.current.position.y = pressed || shown ? 0.035 : 0.06
    if (mat.current) {
      const pulse = guessing && seat === ME && !st.locked[ME] && !chosen ? 0.35 + 0.25 * Math.sin(clock.elapsedTime * 4) : 0
      mat.current.emissiveIntensity = (chosen || shown ? 1.4 : guessing ? 0.25 : 0.05) + pulse
    }
  })
  return (
    <group position={at}>
      <mesh position={[0, 0.015, 0]} material={steel}>
        <cylinderGeometry args={[0.13, 0.14, 0.03, 32]} />
      </mesh>
      <mesh
        ref={cap}
        position={[0, 0.06, 0]}
        onClick={(e) => {
          e.stopPropagation()
          if (seat === ME) useDuel.getState().setCall(call)
        }}
      >
        <cylinderGeometry args={[0.105, 0.11, 0.05, 32]} />
        <meshStandardMaterial
          ref={mat}
          attach="material"
          color={call === 'odd' ? '#ff3d8b' : '#38e1ff'}
          emissive={call === 'odd' ? '#ff3d8b' : '#38e1ff'}
          metalness={0.3}
          roughness={0.35}
        />
        <mesh position={[0, 0.0262, 0]} rotation={[-Math.PI / 2, 0, side > 0 ? 0 : Math.PI]}>
          <planeGeometry args={[0.17, 0.17]} />
          <meshBasicMaterial map={tex} transparent toneMapped={false} />
        </mesh>
      </mesh>
    </group>
  )
}

// ---- the marbles --------------------------------------------------------------------------
type Box = 'jar' | 'vault'
interface Marble {
  box: Box
  owner: number
  slot: number
  from: THREE.Vector3
  pos: THREE.Vector3
  start: number
  dur: number
  /** Visible at the start / end of the current flight. */
  seeFrom: boolean
}

const PALETTE = ['#ff3d8b', '#38e1ff', '#ffd34d', '#8EE04A', '#9A6BFF', '#ff7a3d', '#e9e4d8', '#1FD1C1']

function slotPos(box: Box, owner: number, slot: number, out: THREE.Vector3) {
  const s = sideOf(owner)
  if (box === 'jar') {
    const c = jarAt(s)
    const layer = Math.floor(slot / 7)
    const j = slot % 7
    const a = (j - 1) * (Math.PI / 3) + layer * 0.52
    const r = j === 0 ? 0 : 0.1
    return out.set(c.x + Math.cos(a) * r, c.y + MARBLE_R + 0.026 + layer * 0.078, c.z + Math.sin(a) * r)
  }
  const c = vaultAt(s)
  const row = Math.floor(slot / 5)
  const col = slot % 5
  return out.set(c.x + (col - 2) * 0.098, c.y + 0.025 + MARBLE_R, c.z + s * (row - 0.5) * 0.1)
}

/** Can you see inside this container right now? */
function seeInside(box: Box, owner: number) {
  const st = useDuel.getState()
  if (!st.finalists.includes(ME)) return false
  if (owner === ME) return true
  if (box === 'vault') return st.phase === 'reveal' && display(st).open[owner] > 0.25
  return false
}

function Marbles() {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const geo = useMemo(() => new THREE.SphereGeometry(MARBLE_R, 20, 14), [])
  const mat = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({ roughness: 0.08, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.05, emissive: '#ffffff', emissiveIntensity: 0.08 }),
    [],
  )
  const marbles = useRef<Marble[]>([])
  const game = useRef(-1)
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), s: new THREE.Vector3(), p: new THREE.Vector3(), c: new THREE.Color() }), [])

  useFrame(({ clock }) => {
    const im = mesh.current
    if (!im) return
    const st = useDuel.getState()
    const t = now()
    const [a, b] = st.finalists
    // New game: 10 in each jar.
    if (game.current !== st.game * 1000 + a * 10 + b || st.phase === 'loading') {
      game.current = st.game * 1000 + a * 10 + b
      marbles.current = Array.from({ length: TOTAL }, (_, i) => {
        const owner = i < START_MARBLES ? a : b
        const slot = i % START_MARBLES
        const pos = slotPos('jar', owner, slot, new THREE.Vector3())
        return { box: 'jar' as Box, owner, slot, from: pos.clone(), pos, start: 0, dur: 0, seeFrom: false }
      })
      for (let i = 0; i < TOTAL; i++) {
        tmp.c.set(PALETTE[i % PALETTE.length])
        im.setColorAt(i, tmp.c)
      }
      if (im.instanceColor) im.instanceColor.needsUpdate = true
    }
    const ms = marbles.current
    // ---- route marbles so every container holds what it should ------------------------------
    const d = display(st, t)
    const want = (box: Box, owner: number) => (box === 'jar' ? d.jar[owner] : d.vault[owner]) ?? 0
    const keys: [Box, number][] = [
      ['jar', a],
      ['vault', a],
      ['jar', b],
      ['vault', b],
    ]
    const inBox = (box: Box, owner: number) => ms.filter((m) => m.box === box && m.owner === owner)
    const surplus: Marble[] = []
    const deficit: [Box, number, number][] = []
    for (const [box, owner] of keys) {
      const have = inBox(box, owner)
      const diff = have.length - want(box, owner)
      if (diff > 0) surplus.push(...have.sort((x, y) => y.slot - x.slot).slice(0, diff))
      else if (diff < 0) deficit.push([box, owner, -diff])
    }
    let wave = 0
    for (const [box, owner, n] of deficit) {
      for (let k = 0; k < n && surplus.length; k++) {
        const m = surplus.shift()!
        const used = new Set(inBox(box, owner).map((x) => x.slot))
        let slot = 0
        while (used.has(slot)) slot++
        m.seeFrom = seeInside(m.box, m.owner)
        m.from.copy(m.pos)
        m.box = box
        m.owner = owner
        m.slot = slot
        m.start = t + wave * 0.075
        m.dur = 0.5 + m.from.distanceTo(slotPos(box, owner, slot, tmp.p)) * 0.28
        wave++
      }
    }
    // ---- draw ----------------------------------------------------------------------------
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i]
      const to = slotPos(m.box, m.owner, m.slot, tmp.p)
      const seeTo = seeInside(m.box, m.owner)
      let scale: number
      const k = m.dur > 0 ? (t - m.start) / m.dur : 1
      if (k < 1) {
        const e = ease(Math.max(0, k))
        const dist = m.from.distanceTo(to)
        m.pos.lerpVectors(m.from, to, e)
        m.pos.y += Math.sin(Math.PI * Math.max(0, k)) * (0.25 + dist * 0.22)
        // Pop out of / into a container you can't see inside.
        const vis = (m.seeFrom ? 1 : ease(k * 4)) * (seeTo ? 1 : ease((1 - k) * 4))
        scale = m.seeFrom || seeTo ? vis : 0
      } else {
        m.pos.copy(to)
        // Settled marbles wobble a touch while the vault is open.
        if (m.box === 'vault') m.pos.y += Math.abs(Math.sin(clock.elapsedTime * 5 + i)) * 0.004
        scale = seeTo ? 1 : 0
      }
      tmp.s.setScalar(Math.max(0.0001, scale))
      tmp.q.setFromEuler(new THREE.Euler(clock.elapsedTime * 0.3 + i, i, 0))
      tmp.m.compose(m.pos, tmp.q, tmp.s)
      im.setMatrixAt(i, tmp.m)
    }
    im.instanceMatrix.needsUpdate = true
  })
  return <instancedMesh ref={mesh} args={[geo, mat, TOTAL]} castShadow frustumCulled={false} />
}

/** Spectators can't see a single marble: an anonymous glow flows to whoever gained. */
function CipherFlow() {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const geo = useMemo(() => new THREE.SphereGeometry(0.05, 12, 8), [])
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), p: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3() }), [])
  useFrame(() => {
    const im = mesh.current
    if (!im) return
    const st = useDuel.getState()
    const v = st.verdict
    const k = now() - st.revealAt - TRANSFER_AT
    const on = !st.finalists.includes(ME) && st.phase === 'reveal' && v && k >= 0 && k < 1.6
    for (let i = 0; i < 8; i++) {
      if (!on || !v) {
        tmp.m.makeScale(0.0001, 0.0001, 0.0001)
      } else {
        const from = v.right ? vaultAt(sideOf(v.hider)) : jarAt(sideOf(v.guesser))
        const to = jarAt(sideOf(v.right ? v.guesser : v.hider))
        const e = Math.min(1, Math.max(0, (k - i * 0.08) / 0.9))
        tmp.p.lerpVectors(from, to, ease(e))
        tmp.p.y += 0.15 + Math.sin(Math.PI * e) * 0.5
        const s = e > 0 && e < 1 ? 1 : 0.0001
        tmp.m.makeScale(s, s, s).setPosition(tmp.p)
      }
      im.setMatrixAt(i, tmp.m)
    }
    im.instanceMatrix.needsUpdate = true
  })
  return (
    <instancedMesh ref={mesh} args={[geo, undefined, 8]} frustumCulled={false}>
      <meshBasicMaterial color="#38e1ff" toneMapped={false} />
    </instancedMesh>
  )
}

// ---- the call / verdict hologram over the table ------------------------------------------
const GLYPHS = '0123456789ABCDEF#$%&*+=<>?'
function Hologram() {
  const { ctx, canvas, tex } = useMemo(() => canvasTex(512, 256), [])
  const sprite = useRef<THREE.Sprite>(null)
  const last = useRef('')
  const flashed = useRef('')
  useFrame(({ clock }) => {
    const st = useDuel.getState()
    const v = st.verdict
    const k = now() - st.revealAt
    let head = ''
    let sub = ''
    let color = '#ffffff'
    let scramble = false
    const playing = st.finalists.includes(ME)
    if (st.phase === 'stepping' || st.phase === 'checking') {
      scramble = true
      sub = 'ENCRYPTED'
      color = '#38e1ff'
    } else if (st.phase === 'reveal' && v) {
      if (k < VERDICT_AT) {
        head = `${v.call.toUpperCase()}?`
        sub = `${v.guesser === ME ? 'YOU' : CAST[v.guesser].name.toUpperCase()} CALLED`
        color = v.call === 'odd' ? '#ff3d8b' : '#38e1ff'
      } else {
        head = v.right ? 'RIGHT' : 'WRONG'
        // The count is private: only the finalists learn it (from their own pouch).
        sub = playing ? `${v.hidden} HIDDEN · ${v.hidden % 2 ? 'ODD' : 'EVEN'}` : 'COUNT STAYS PRIVATE'
        color = v.right ? '#8EE04A' : '#ff6b7a'
        const key = `${st.game}-${st.round}`
        if (flashed.current !== key) {
          flashed.current = key
          flash(0.5)
        }
      }
    } else if (st.phase === 'choosing') {
      head = 'ODD · EVEN'
      sub = `${st.hider === ME ? 'YOU' : CAST[st.hider].name.toUpperCase()} HIDES`
      color = '#ffd34d'
    }
    if (sprite.current) {
      const on = head !== '' || scramble
      const target = on ? 1 : 0
      const sc = sprite.current.scale
      const s = sc.y + (target * 0.5 - sc.y) * 0.15
      sc.set(s * 2, s, 1)
      sprite.current.position.y = TABLE_Y + 0.75 + Math.sin(clock.elapsedTime * 1.3) * 0.02
    }
    if (scramble) {
      const t = Math.floor(clock.elapsedTime * 12)
      head = Array.from({ length: 6 }, (_, i) => GLYPHS[(t * 7 + i * 13) % GLYPHS.length]).join('')
    }
    const key = head + sub + color
    if (key === last.current) return
    last.current = key
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.shadowColor = color
    ctx.shadowBlur = 24
    ctx.fillStyle = color
    ctx.font = '700 132px "Barlow Condensed", sans-serif'
    ctx.fillText(head, 256, 104)
    ctx.shadowBlur = 8
    ctx.fillStyle = '#e8ecf4'
    ctx.font = '600 40px "Barlow Condensed", sans-serif'
    ctx.fillText(sub, 256, 208)
    tex.needsUpdate = true
  })
  return (
    <sprite ref={sprite} position={[0, TABLE_Y + 0.75, 0]} scale={[0.0001, 0.0001, 1]}>
      <spriteMaterial map={tex} transparent toneMapped={false} depthWrite={false} opacity={0.95} />
    </sprite>
  )
}

// ---- the finalists ------------------------------------------------------------------------
function glyphTexture(seat: number) {
  const { ctx, tex } = canvasTex(128, 128)
  ctx.fillStyle = CAST[seat].color
  drawGlyph(ctx, CAST[seat].glyph, 128)
  ctx.fill()
  tex.needsUpdate = true
  return tex
}

/** Name and role over a finalist's head, so anyone watching knows who's doing what. */
function NameTag({ seat }: { seat: number }) {
  const { ctx, canvas, tex } = useMemo(() => canvasTex(512, 160), [])
  const glyph = useMemo(() => glyphTexture(seat), [seat])
  const last = useRef('')
  useFrame(() => {
    const st = useDuel.getState()
    const role =
      st.champion !== null
        ? st.champion === seat
          ? 'CHAMPION'
          : 'RUNNER-UP'
        : st.round === 0
          ? 'FINALIST'
          : st.hider === seat
            ? 'HIDES'
            : 'CALLS'
    const sealed = st.phase === 'choosing' && st.locked[seat]
    const key = role + sealed
    if (key === last.current) return
    last.current = key
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = 'rgba(6, 8, 14, 0.78)'
    ctx.beginPath()
    ctx.roundRect(8, 8, 496, 144, 28)
    ctx.fill()
    ctx.strokeStyle = CAST[seat].color
    ctx.lineWidth = 5
    ctx.stroke()
    ctx.drawImage(glyph.image as HTMLCanvasElement, 30, 40, 80, 80)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#ffffff'
    ctx.font = '700 62px "Barlow Condensed", sans-serif'
    ctx.fillText(CAST[seat].name.toUpperCase(), 132, 58)
    ctx.fillStyle = role === 'HIDES' ? '#ffd34d' : role === 'CALLS' ? '#38e1ff' : role === 'CHAMPION' ? '#8EE04A' : '#aab3c5'
    ctx.font = '600 44px "Barlow Condensed", sans-serif'
    ctx.fillText(sealed ? `${role} · SEALED` : role, 132, 112)
    tex.needsUpdate = true
  })
  return (
    <sprite position={[0, 2.08, 0]} scale={[0.64, 0.2, 1]}>
      <spriteMaterial map={tex} transparent toneMapped={false} depthWrite={false} />
    </sprite>
  )
}

function Finalist({ seat, side }: { seat: number; side: number }) {
  const char = useCharacter(CAST[seat].id, seat === ME ? 'idle' : 'nervous')
  const bones = useMemo(() => findBones(char.scene), [char.scene])
  // Finalists hold each other's eye across the table.
  const oppHead = useMemo(() => new THREE.Vector3(), [])
  useFace(char, () => duelFace(seat, oppHead.copy(faceAt(-side))))
  const root = useRef<THREE.Group>(null)
  const ctl = useRef({ until: 0, clip: 'idle' as ClipId, key: '', lockKey: '', champKey: '', champAt: 0 })
  useFrame(({ clock }) => {
    const g = root.current
    if (!g) return
    const st = useDuel.getState()
    const s = ctl.current
    const t = now()
    const roundKey = `${st.game}-${st.round}`
    // Seal: a firm press on the table.
    if (st.locked[seat] && s.lockKey !== roundKey) {
      s.lockKey = roundKey
      s.clip = 'button'
      s.until = t + 2.4
      char.play('button', { restart: true, fade: 0.2 })
    }
    // Verdict: whoever gains marbles celebrates, whoever pays slumps.
    const v = st.verdict
    if (st.phase === 'reveal' && v && t - st.revealAt >= VERDICT_AT + 0.2 && s.key !== roundKey) {
      s.key = roundKey
      const gains = v.right ? v.guesser === seat : v.hider === seat
      s.clip = gains ? 'victory' : 'defeated'
      s.until = t + 3.6
      char.play(s.clip, { restart: true, fade: 0.25 })
    }
    if (st.champion !== null) {
      if (s.champKey !== `${st.game}`) {
        s.champKey = `${st.game}`
        s.champAt = t
        s.clip = st.champion === seat ? 'victory' : 'defeated'
        s.until = Infinity
        char.play(s.clip, { restart: true, fade: 0.3 })
      } else if (st.champion === seat && t - s.champAt > 4.5) {
        s.champAt = t
        char.play('victory', { restart: true, fade: 0.3 })
      }
    }
    if (t > s.until) {
      const tense = st.phase === 'stepping' || st.phase === 'checking' || st.phase === 'reveal'
      char.play(tense ? 'nervous' : seat === ME ? 'idle' : 'nervous', { fade: 0.4 })
      s.clip = 'idle'
    }
    // Lean over the table and watch the vault while it matters.
    const pose: PoseLayer = {}
    const lookingDown = st.phase === 'choosing' || (st.phase === 'reveal' && t - st.revealAt < TRANSFER_AT + 1)
    if (s.clip === 'idle' || s.clip === 'nervous' || t > s.until) {
      pose.lean = lookingDown ? 0.2 : 0.06
      pose.lookDown = lookingDown ? 0.35 : 0.05
      pose.tilt = Math.sin(clock.elapsedTime * 0.7 + seat) * 0.03
    }
    applyPose(g, bones, pose)
  })
  return (
    <group ref={root} position={[0, 0, side * STAND_Z]} rotation-y={side > 0 ? Math.PI : 0}>
      <primitive object={char.scene} />
      {/* Your own tag would sit in the over-the-shoulder shots; the HUD has yours. */}
      {seat !== ME && <NameTag seat={seat} />}
      {/* Rim light in their colour, from behind. */}
      <pointLight position={[0, 2.4, -0.9]} color={CAST[seat].color} intensity={6} distance={4} decay={2} />
    </group>
  )
}

// ---- spotlight ------------------------------------------------------------------------------
function TableSpot() {
  const light = useRef<THREE.SpotLight>(null)
  const target = useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(0, TABLE_Y, 0)
    return o
  }, [])
  useFrame(() => {
    const st = useDuel.getState()
    const dark = st.phase === 'stepping' || st.phase === 'checking'
    const want = dark ? 40 : 140 + 60 * fx.light
    if (light.current) light.current.intensity += (want - light.current.intensity) * 0.06
  })
  return (
    <>
      <primitive object={target} />
      <spotLight
        ref={light}
        target={target}
        position={[0, 8.5, 0.4]}
        color="#fff2d6"
        angle={0.34}
        penumbra={0.55}
        distance={14}
        decay={1.1}
        intensity={140}
        castShadow
        shadow-mapSize={[1024, 1024]}
      />
    </>
  )
}

export function DuelSet() {
  const finalists = useDuel((s) => s.finalists)
  const game = useDuel((s) => s.game)
  const [a, b] = finalists
  return (
    <group>
      <Platform />
      <Table />
      <TableSpot />
      <Hologram />
      {[a, b].map((seat, i) => {
        const side = i === 0 ? 1 : -1
        return (
          <group key={`${game}-${seat}`}>
            <Vault seat={seat} side={side} />
            <Jar seat={seat} side={side} />
            <CallButton seat={seat} side={side} call="odd" />
            <CallButton seat={seat} side={side} call="even" />
          </group>
        )
      })}
      <Marbles />
      <CipherFlow />
    </group>
  )
}

export function Finalists() {
  const [a, b] = useDuel((s) => s.finalists)
  return (
    <>
      <Finalist key={`f-${a}`} seat={a} side={1} />
      <Finalist key={`f-${b}`} seat={b} side={-1} />
    </>
  )
}

