import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { fx } from '../fx'
import { CAST, ME } from '../trapdoor/round'
import { RISE_AT, useDuel } from './duel'
import { COVER_Z, PLATFORM_R, PODIUM_H, STAND_Z, slotX, suspense } from './layout'
import { emitCard } from './particles'

/**
 * Everything on the final's set that isn't a cover or a person: the platform and its markings,
 * the position pads, the four lighting towers and their beams, the fill light, the confetti.
 */
const now = () => performance.now() / 1000

function canvasTex(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return { canvas, ctx: canvas.getContext('2d')!, tex }
}

// ---- the platform -------------------------------------------------------------------------
/** The painted deck. Canvas x runs along world X, canvas y along world Z. */
function deckTexture(colors: [string, string]) {
  const N = 1024
  const { ctx, tex } = canvasTex(N, N)
  const m = N / (PLATFORM_R * 2) // pixels per metre
  const X = (x: number) => N / 2 + x * m
  const Z = (z: number) => N / 2 + z * m
  const g = ctx.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2)
  g.addColorStop(0, '#232838')
  g.addColorStop(0.6, '#171b27')
  g.addColorStop(1, '#0f121b')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, N, N)
  // Deck plates.
  ctx.strokeStyle = 'rgba(0,0,0,0.45)'
  ctx.lineWidth = 3
  for (let i = 1; i < 8; i++) {
    ctx.beginPath()
    ctx.moveTo((i * N) / 8, 0)
    ctx.lineTo((i * N) / 8, N)
    ctx.moveTo(0, (i * N) / 8)
    ctx.lineTo(N, (i * N) / 8)
    ctx.stroke()
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.05)'
  ctx.lineWidth = 1
  for (let i = 1; i < 8; i++) {
    ctx.beginPath()
    ctx.moveTo((i * N) / 8 + 3, 0)
    ctx.lineTo((i * N) / 8 + 3, N)
    ctx.moveTo(0, (i * N) / 8 + 3)
    ctx.lineTo(N, (i * N) / 8 + 3)
    ctx.stroke()
  }
  // Each half is tinted in its finalist's colour, towards its own edge.
  ;[1, -1].forEach((side, i) => {
    const tint = ctx.createLinearGradient(0, Z(side * 0.4), 0, Z(side * PLATFORM_R))
    tint.addColorStop(0, 'rgba(0,0,0,0)')
    tint.addColorStop(1, colors[i])
    ctx.globalAlpha = 0.22
    ctx.fillStyle = tint
    ctx.fillRect(0, side > 0 ? N / 2 : 0, N, N / 2)
    ctx.globalAlpha = 1
    // Firing lanes: from each standing position, past its cover, to the middle.
    for (let slot = 0; slot < 3; slot++) {
      const x = slotX(slot)
      ctx.strokeStyle = 'rgba(210,220,240,0.16)'
      ctx.lineWidth = 4
      ctx.setLineDash([18, 14])
      ctx.beginPath()
      ctx.moveTo(X(x - 0.6), Z(side * (STAND_Z + 0.45)))
      ctx.lineTo(X(x - 0.6), Z(side * 0.5))
      ctx.moveTo(X(x + 0.6), Z(side * (STAND_Z + 0.45)))
      ctx.lineTo(X(x + 0.6), Z(side * 0.5))
      ctx.stroke()
      ctx.setLineDash([])
      // Hazard hatching under the cover.
      ctx.save()
      ctx.beginPath()
      ctx.rect(X(x - 0.6), Z(side * COVER_Z) - 0.2 * m, 1.2 * m, 0.4 * m)
      ctx.clip()
      ctx.strokeStyle = 'rgba(255,196,60,0.34)'
      ctx.lineWidth = 9
      for (let k = -8; k < 24; k++) {
        ctx.beginPath()
        ctx.moveTo(X(x - 0.6) + k * 22, Z(side * COVER_Z) + 0.25 * m)
        ctx.lineTo(X(x - 0.6) + k * 22 + 0.5 * m, Z(side * COVER_Z) - 0.25 * m)
        ctx.stroke()
      }
      ctx.restore()
    }
  })
  // No man's land: a band across the middle with a target at its heart.
  ctx.fillStyle = 'rgba(0,0,0,0.3)'
  ctx.fillRect(0, Z(-0.5), N, m)
  ctx.strokeStyle = 'rgba(230,236,248,0.3)'
  ctx.lineWidth = 5
  for (const r of [0.42, 0.78, 1.14]) {
    ctx.beginPath()
    ctx.arc(N / 2, N / 2, r * m, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.moveTo(X(-1.3), N / 2)
  ctx.lineTo(X(-0.2), N / 2)
  ctx.moveTo(X(0.2), N / 2)
  ctx.lineTo(X(1.3), N / 2)
  ctx.moveTo(N / 2, Z(-1.3))
  ctx.lineTo(N / 2, Z(-0.2))
  ctx.moveTo(N / 2, Z(0.2))
  ctx.lineTo(N / 2, Z(1.3))
  ctx.stroke()
  // Ticks round the rim.
  ctx.strokeStyle = 'rgba(230,236,248,0.28)'
  ctx.lineWidth = 4
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2
    const r0 = (PLATFORM_R - (i % 6 === 0 ? 0.34 : 0.2)) * m
    const r1 = (PLATFORM_R - 0.1) * m
    ctx.beginPath()
    ctx.moveTo(N / 2 + Math.cos(a) * r0, N / 2 + Math.sin(a) * r0)
    ctx.lineTo(N / 2 + Math.cos(a) * r1, N / 2 + Math.sin(a) * r1)
    ctx.stroke()
  }
  // Scuffs, so it isn't showroom-clean.
  for (let i = 0; i < 260; i++) {
    const a = Math.random() * 6.28
    const r = Math.random() * N * 0.48
    const x = N / 2 + Math.cos(a) * r
    const y = N / 2 + Math.sin(a) * r
    ctx.strokeStyle = `rgba(255,255,255,${0.015 + Math.random() * 0.03})`
    ctx.lineWidth = 1 + Math.random() * 2
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 60)
    ctx.stroke()
  }
  tex.needsUpdate = true
  return tex
}

/** Corner brackets and a pair of footprints: where a finalist stands behind a cover. */
function padTexture() {
  const { ctx, tex } = canvasTex(256, 192)
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 12
  ctx.lineCap = 'square'
  const L = 44
  for (const [x, y, sx, sy] of [
    [14, 14, 1, 1],
    [242, 14, -1, 1],
    [14, 178, 1, -1],
    [242, 178, -1, -1],
  ]) {
    ctx.beginPath()
    ctx.moveTo(x + sx * L, y)
    ctx.lineTo(x, y)
    ctx.lineTo(x, y + sy * L)
    ctx.stroke()
  }
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  for (const x of [100, 156]) {
    ctx.beginPath()
    ctx.ellipse(x, 96, 16, 34, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  tex.needsUpdate = true
  return tex
}

/** Lit segments for the riser round the platform's edge. */
function riserTexture() {
  const { ctx, tex } = canvasTex(64, 16)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, 64, 16)
  ctx.fillStyle = '#fff'
  ctx.fillRect(6, 3, 40, 10)
  tex.wrapS = THREE.RepeatWrapping
  tex.repeat.set(40, 1)
  tex.needsUpdate = true
  return tex
}

function Pad({ seat, side, slot, tex }: { seat: number; side: number; slot: number; tex: THREE.Texture }) {
  const mat = useRef<THREE.MeshBasicMaterial>(null)
  const color = useMemo(() => new THREE.Color(CAST[seat].color), [seat])
  const level = useRef(0.3)
  useFrame(({ clock }, dt) => {
    const st = useDuel.getState()
    const pending = st.phase === 'choosing' || st.phase === 'stepping' || st.phase === 'checking'
    let want = 0.32
    if (st.broken[seat] === slot) want = 0.03
    // Only your own choice is known before the reveal; afterwards both are.
    else if (seat === ME && pending && st.myHide === slot) want = 1.9 + 0.4 * Math.sin(clock.elapsedTime * 5)
    else if (st.phase === 'reveal' && st.verdict?.hide[seat] === slot && now() - st.revealAt >= RISE_AT) want = 2.2
    else if (st.phase === 'stepping' || st.phase === 'checking') want = 0.14
    level.current += (want - level.current) * (1 - Math.exp(-Math.min(dt, 0.1) * 8))
    mat.current?.color.copy(color).multiplyScalar(level.current)
  })
  return (
    <mesh position={[slotX(slot), 0.008, side * STAND_Z]} rotation-x={-Math.PI / 2}>
      <planeGeometry args={[1.0, 0.75]} />
      <meshBasicMaterial ref={mat} map={tex} transparent depthWrite={false} toneMapped={false} blending={THREE.AdditiveBlending} />
    </mesh>
  )
}

export function Platform() {
  const finalists = useDuel((s) => s.finalists)
  const ring = useRef<THREE.MeshBasicMaterial>(null)
  const line = useRef<THREE.MeshBasicMaterial>(null)
  const riser = useRef<THREE.MeshBasicMaterial>(null)
  const deck = useMemo(() => deckTexture([CAST[finalists[0]].color, CAST[finalists[1]].color]), [finalists])
  const pad = useMemo(() => padTexture(), [])
  const riserTex = useMemo(() => riserTexture(), [])
  useFrame((_, dt) => {
    const st = useDuel.getState()
    const dark = st.phase === 'stepping' || st.phase === 'checking'
    // Sealed: the deck beats like a heart, quicker as the reveal comes.
    const pulse = dark ? 0.3 + 0.7 * Math.pow(Math.abs(Math.sin(suspense.phase * Math.PI * 0.5)), 6) : 1
    ring.current?.color.setRGB(1.6 * pulse, 0.9 * pulse, 0.25 * pulse)
    line.current?.color.setRGB(0.25 + fx.flash, 0.9 * pulse + fx.flash, 1.1 * pulse + fx.flash)
    // The riser lights chase round the edge: slowly while they choose, fast once it's sealed.
    riserTex.offset.x += dt * (dark ? 0.6 + 1.6 * suspense.level : st.champion !== null ? 0.5 : 0.12)
    const k = dark ? 0.55 : 0.3 + 0.9 * fx.light
    riser.current?.color.setRGB(1.5 * k, 0.85 * k, 0.3 * k)
  })
  return (
    <group>
      {/* Two steps down to the arena floor. */}
      <mesh position={[0, -0.16, 0]} receiveShadow>
        <cylinderGeometry args={[PLATFORM_R + 0.05, PLATFORM_R + 0.2, 0.32, 96]} />
        <meshStandardMaterial color="#0d0f16" metalness={0.7} roughness={0.35} />
      </mesh>
      <mesh position={[0, -0.46, 0]} receiveShadow>
        <cylinderGeometry args={[PLATFORM_R + 0.75, PLATFORM_R + 0.9, 0.28, 96]} />
        <meshStandardMaterial color="#10131c" metalness={0.75} roughness={0.3} />
      </mesh>
      <mesh position={[0, -0.17, 0]}>
        <cylinderGeometry args={[PLATFORM_R + 0.14, PLATFORM_R + 0.14, 0.12, 96, 1, true]} />
        <meshBasicMaterial ref={riser} map={riserTex} toneMapped={false} />
      </mesh>
      <mesh position={[0, -0.315, 0]} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[PLATFORM_R + 0.62, PLATFORM_R + 0.68, 96]} />
        <meshBasicMaterial color={[0.2, 0.75, 0.95]} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.002, 0]} rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[PLATFORM_R, 96]} />
        <meshStandardMaterial map={deck} metalness={0.55} roughness={0.3} envMapIntensity={1.4} />
      </mesh>
      <mesh position={[0, 0.004, 0]} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[PLATFORM_R - 0.05, PLATFORM_R + 0.05, 128]} />
        <meshBasicMaterial ref={ring} color="#ffb020" toneMapped={false} />
      </mesh>
      {/* No man's land: the line the paint crosses. */}
      <mesh position={[0, 0.006, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[7.9, 0.07]} />
        <meshBasicMaterial ref={line} color="#38e1ff" toneMapped={false} />
      </mesh>
      {finalists.map((seat, i) => [0, 1, 2].map((slot) => <Pad key={`${seat}-${slot}`} seat={seat} side={i === 0 ? 1 : -1} slot={slot} tex={pad} />))}
      {/* The arena floor around the stage. */}
      <mesh position={[0, -0.6, 0]} rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[17.2, 64]} />
        <meshStandardMaterial color="#0b0d13" metalness={0.6} roughness={0.32} />
      </mesh>
    </group>
  )
}

// ---- lighting towers ------------------------------------------------------------------------
const TOWER_X = 4.9
const TOWER_Z = 6.3
const TOWER_H = 5.6
const TOWER_BASE = -0.6

function latticeTexture() {
  const { ctx, tex } = canvasTex(64, 128)
  ctx.clearRect(0, 0, 64, 128)
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 7
  ctx.strokeRect(3.5, 0, 57, 128)
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.moveTo(4, 2)
  ctx.lineTo(60, 126)
  ctx.moveTo(60, 2)
  ctx.lineTo(4, 126)
  ctx.moveTo(0, 2)
  ctx.lineTo(64, 2)
  ctx.moveTo(0, 126)
  ctx.lineTo(64, 126)
  ctx.stroke()
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(1, 7)
  tex.needsUpdate = true
  return tex
}

const beamShader = {
  vertexShader: /* glsl */ `
    varying float vAlong;
    varying vec3 vNormal;
    varying vec3 vView;
    void main() {
      vAlong = uv.y;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vNormal = normalize(normalMatrix * normal);
      vView = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 uColor;
    uniform float uOpacity;
    varying float vAlong;
    varying vec3 vNormal;
    varying vec3 vView;
    void main() {
      // Brightest at the lamp, gone before the floor; soft at the cone's edges.
      float along = pow(vAlong, 1.6) * smoothstep(0.0, 0.12, vAlong);
      float rim = pow(abs(dot(normalize(vNormal), normalize(vView))), 1.4);
      gl_FragColor = vec4(uColor * along * rim * uOpacity, 1.0);
    }`,
}

const DOWN = new THREE.Vector3(0, -1, 0)
const _dir = new THREE.Vector3()
const _to = new THREE.Vector3()

function Tower({ x, z, seat }: { x: number; z: number; seat: number }) {
  const lattice = useMemo(() => latticeTexture(), [])
  const head = useRef<THREE.Group>(null)
  const beam = useRef<THREE.Mesh>(null)
  const lens = useRef<THREE.MeshBasicMaterial>(null)
  // Built by hand: the uniforms are written every frame, so they must be this exact object.
  const beamMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        ...beamShader,
        uniforms: { uColor: { value: new THREE.Color() }, uOpacity: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    [],
  )
  const uniforms = beamMat.uniforms
  // The cone hangs from its tip: uv.y = 1 at the lamp.
  const cone = useMemo(() => {
    const g = new THREE.CylinderGeometry(0.1, 1.15, 1, 28, 1, true)
    g.translate(0, -0.5, 0)
    return g
  }, [])
  const own = useMemo(() => new THREE.Color(CAST[seat].color), [seat])
  const col = useMemo(() => new THREE.Color(CAST[seat].color), [seat])
  const level = useRef(0)
  const top = TOWER_BASE + TOWER_H
  const phase0 = x * 0.7 + z * 0.3
  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const st = useDuel.getState()
    const t = clock.elapsedTime
    const side = Math.sign(z)
    let want = 0.5
    let sway = 0.5
    // Default aim: the middle of this tower's own row.
    _to.set(0, 0.6, side * STAND_Z)
    let tint = own
    if (st.champion !== null) {
      // Every beam goes to the champion, in their colour, sweeping.
      _to.set(0, PODIUM_H + 1.3, 0)
      tint = champColor.set(CAST[st.champion].color)
      want = 1.5
      sway = 1.6
    } else if (st.phase === 'choosing') {
      // A row nobody can place stays unlit (darkness = encrypted).
      want = seat === ME ? 0.32 : 0.1
    } else if (st.phase === 'stepping' || st.phase === 'checking') {
      // Searchlights rake along the covers of their row: somebody is behind one of them.
      want = 0.3 + 0.25 * suspense.level
      sway = 0
      _to.set(Math.sin(suspense.phase * 0.55 + phase0) * 2.0, 0.7, side * COVER_Z)
    } else if (st.phase === 'reveal') {
      const k = now() - st.revealAt
      want = k >= RISE_AT ? 1.3 : 0.06
      if (st.verdict && k >= RISE_AT) _to.set(slotX(st.verdict.hide[seat]), 0.9, side * STAND_Z)
      sway = 0
    } else if (st.phase === 'intro') {
      want = 0.9
      sway = 1.2
    }
    level.current += (want - level.current) * (1 - Math.exp(-dt * 5))
    col.lerp(tint, 1 - Math.exp(-dt * 4))
    _to.x += Math.sin(t * 0.7 + phase0) * sway
    _to.z += Math.cos(t * 0.53 + phase0 * 1.7) * sway * 0.6
    const h = head.current
    if (h) {
      _dir.copy(_to).sub(h.position)
      const len = _dir.length()
      _dir.divideScalar(len)
      h.quaternion.setFromUnitVectors(DOWN, _dir)
      if (beam.current) beam.current.scale.set(1, len * 1.02, 1)
    }
    uniforms.uColor.value.copy(col)
    uniforms.uOpacity.value = level.current * 0.5
    lens.current?.color.copy(col).multiplyScalar(0.4 + 3.2 * level.current)
  })
  return (
    <group>
      <mesh position={[x, TOWER_BASE + TOWER_H / 2, z]}>
        <boxGeometry args={[0.42, TOWER_H, 0.42]} />
        <meshStandardMaterial map={lattice} alphaTest={0.5} color="#4a5263" metalness={0.8} roughness={0.4} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[x, TOWER_BASE + 0.06, z]} receiveShadow>
        <boxGeometry args={[0.9, 0.12, 0.9]} />
        <meshStandardMaterial color="#141821" metalness={0.8} roughness={0.35} />
      </mesh>
      <group ref={head} position={[x, top, z]}>
        {/* The lamp: its −Y is the way it points. */}
        <mesh position={[0, 0.06, 0]}>
          <cylinderGeometry args={[0.2, 0.15, 0.36, 16]} />
          <meshStandardMaterial color="#1a1e29" metalness={0.8} roughness={0.35} />
        </mesh>
        <mesh position={[0, -0.125, 0]} rotation-x={Math.PI / 2}>
          <circleGeometry args={[0.135, 20]} />
          <meshBasicMaterial ref={lens} toneMapped={false} />
        </mesh>
        <mesh ref={beam} geometry={cone} material={beamMat} position={[0, -0.13, 0]} renderOrder={5} />
      </group>
    </group>
  )
}
const champColor = new THREE.Color()

export function Towers() {
  const [a, b] = useDuel((s) => s.finalists)
  return (
    <>
      <Tower x={TOWER_X} z={TOWER_Z} seat={a} />
      <Tower x={-TOWER_X} z={TOWER_Z} seat={a} />
      <Tower x={TOWER_X} z={-TOWER_Z} seat={b} />
      <Tower x={-TOWER_X} z={-TOWER_Z} seat={b} />
    </>
  )
}

// ---- fill and host light --------------------------------------------------------------------
/**
 * The arena goes nearly black for the final (darkness = encrypted). A cool wash from straight
 * above keeps the set's shapes readable without lighting anybody's face, and the host keeps a
 * light of his own so he never becomes a pair of shoes.
 */
export function SetFill({ host }: { host: [number, number, number] }) {
  const wash = useRef<THREE.HemisphereLight>(null)
  const target = useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(host[0], 1.2, host[2])
    return o
  }, [host])
  useFrame(() => {
    // Strongest when the house lights are lowest.
    if (wash.current) wash.current.intensity = 0.34 * (1 - Math.min(1, fx.light)) + 0.05
  })
  return (
    <>
      <hemisphereLight ref={wash} args={['#7f9cff', '#1a1020', 0.2]} />
      <primitive object={target} />
      <spotLight target={target} position={[host[0] + 1.6, 5.2, host[2] + 2.2]} color="#fff0dc" angle={0.3} penumbra={0.8} distance={9} decay={1.2} intensity={34} />
    </>
  )
}

// ---- confetti -------------------------------------------------------------------------------
const _at = new THREE.Vector3()
const CONFETTI_S = 16
const PALETTE = ['#ffffff', '#ffd34d']

/** The champion's colour comes down from the roof. */
export function Celebration() {
  const s = useRef({ key: '', at: 0, owed: 0 })
  useFrame((_, dtRaw) => {
    const st = useDuel.getState()
    if (st.champion === null) {
      s.current.key = ''
      return
    }
    const c = s.current
    const key = `${st.game}-${st.champion}`
    const t = now()
    if (c.key !== key) {
      c.key = key
      c.at = t
      c.owed = 40
    }
    const age = t - c.at
    if (age > CONFETTI_S) return
    // A burst, then a steady fall that thins out.
    c.owed += Math.min(dtRaw, 0.05) * 46 * (1 - (age / CONFETTI_S) * 0.6)
    while (c.owed >= 1) {
      c.owed -= 1
      const a = Math.random() * 6.28
      const r = Math.sqrt(Math.random()) * 3.0
      // Over the podium at centre stage.
      _at.set(Math.cos(a) * r, 6 + Math.random() * 2.5, Math.sin(a) * r)
      const pickOwn = Math.random() < 0.6
      emitCard(_at, pickOwn ? CAST[st.champion].color : PALETTE[Math.floor(Math.random() * PALETTE.length)], 0.012)
    }
  })
  return null
}
