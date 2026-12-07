import { useMemo, useRef } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { CAST, ME } from '../trapdoor/round'
import { fx } from '../fx'
import {
  CHASM_HALF_W,
  CHECK_S,
  COL_GAP,
  FINISH_Z,
  MISS_HANG,
  PCOLS,
  PROWS,
  SAFE_W,
  START_Z,
  colX,
  isMiss,
  key,
  myOdds,
  rowZ,
  runwayOf,
  usePath,
  watching,
} from './path'

// ---- shared geometry -------------------------------------------------------------------------
const SHAFT_LEN = 44
const CAP_R = 0.56
const shaftGeo = new THREE.CylinderGeometry(0.38, 0.38, SHAFT_LEN, 6, 1)
const collarGeo = new THREE.CylinderGeometry(CAP_R * 0.95, 0.38, 0.32, 6, 1)
const capGeo = new THREE.CylinderGeometry(CAP_R, CAP_R, 0.12, 6, 1)
const bandGeo = new THREE.CylinderGeometry(CAP_R + 0.012, CAP_R + 0.012, 0.045, 6, 1, true)
const ringGeo = new THREE.RingGeometry(CAP_R * 0.78, CAP_R * 0.96, 6, 1)
const hitGeo = new THREE.CylinderGeometry(CAP_R, CAP_R, 1.2, 6, 1)
const chunkGeo = new THREE.DodecahedronGeometry(0.14, 0)

function panelTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, repeat: [number, number]) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(...repeat)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** Stone-and-steel column: segment seams, a bolt line, grime. */
const shaftMap = panelTexture(
  64,
  256,
  (ctx) => {
    ctx.fillStyle = '#23262e'
    ctx.fillRect(0, 0, 64, 256)
    for (let i = 0; i < 900; i++) {
      const v = 20 + Math.random() * 30
      ctx.fillStyle = `rgba(${v},${v},${v + 6},0.35)`
      ctx.fillRect(Math.random() * 64, Math.random() * 256, 2, 2 + Math.random() * 6)
    }
    ctx.fillStyle = '#0c0d11'
    ctx.fillRect(0, 0, 64, 5)
    ctx.fillRect(0, 128, 64, 3)
    ctx.fillStyle = '#4a4f5c'
    for (let y = 14; y < 256; y += 28) ctx.fillRect(30, y, 4, 4)
  },
  [1, 9],
)
/** Thin vertical light channels in the column: lit from inside, fading into the deep. */
const shaftGlow = panelTexture(
  64,
  256,
  (ctx) => {
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, 64, 256)
    ctx.fillStyle = '#fff'
    ctx.fillRect(8, 0, 2, 256)
    ctx.fillRect(54, 0, 2, 256)
  },
  [1, 9],
)
const shaftMat = new THREE.MeshStandardMaterial({
  map: shaftMap,
  roughness: 0.78,
  metalness: 0.35,
  emissive: new THREE.Color('#3a6dff'),
  emissiveMap: shaftGlow,
  emissiveIntensity: 0.55,
})
const collarMat = new THREE.MeshStandardMaterial({ color: '#2d313b', roughness: 0.35, metalness: 0.85 })
const chunkMat = new THREE.MeshStandardMaterial({ color: '#2a2e38', roughness: 0.85, flatShading: true })

// ---- sparks (one shared pool) ------------------------------------------------------------------
const SPARKS = 500
const sparkPos = new Float32Array(SPARKS * 3).fill(-999)
const sparkVel = new Float32Array(SPARKS * 3)
const sparkLife = new Float32Array(SPARKS)
let sparkHead = 0
export function emitSparks(x: number, y: number, z: number, n: number, power = 1) {
  for (let i = 0; i < n; i++) {
    const k = sparkHead++ % SPARKS
    const a = Math.random() * Math.PI * 2
    const r = CAP_R * (0.8 + Math.random() * 0.25)
    sparkPos.set([x + Math.cos(a) * r, y, z + Math.sin(a) * r], k * 3)
    const sp = power * (1 + Math.random() * 2.2)
    sparkVel.set([Math.cos(a) * sp, (0.5 + Math.random() * 1.6) * power, Math.sin(a) * sp], k * 3)
    sparkLife[k] = 0.35 + Math.random() * 0.6
  }
}
function Sparks() {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3))
    return g
  }, [])
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05)
    for (let i = 0; i < SPARKS; i++) {
      if (sparkLife[i] <= 0) continue
      sparkLife[i] -= dt
      sparkVel[i * 3 + 1] -= 9.8 * dt
      sparkPos[i * 3] += sparkVel[i * 3] * dt
      sparkPos[i * 3 + 1] += sparkVel[i * 3 + 1] * dt
      sparkPos[i * 3 + 2] += sparkVel[i * 3 + 2] * dt
      if (sparkLife[i] <= 0) sparkPos[i * 3 + 1] = -999
    }
    geo.attributes.position.needsUpdate = true
  })
  return (
    <points geometry={geo} frustumCulled={false}>
      <pointsMaterial color="#ffb347" size={0.07} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
    </points>
  )
}

// ---- the pillar --------------------------------------------------------------------------------
interface Look {
  /** Vertical offset (negative = still down in the chasm). */
  rise: number
  /** 0..1 creak and shake while the chain decides. */
  strain: number
  band: THREE.Color
  bandGlow: number
  top: THREE.Color
  topGlow: number
  ring: number
  ringColor: THREE.Color
  /** Seconds since it shattered (−1 = intact, large = gone). */
  shatterT: number
  /** 0..1 bright "locked" flash after a safe verdict. */
  lockFlash: number
}

const C = {
  idle: new THREE.Color('#3554a8'),
  dark: new THREE.Color('#1a1e29'),
  odds: new THREE.Color('#ffb547'),
  trail: new THREE.Color('#ffc15a'),
  safe: new THREE.Color('#5cf08a'),
  bad: new THREE.Color('#ff2d3d'),
  scan: new THREE.Color('#38e1ff'),
  white: new THREE.Color('#ffffff'),
}

const blankLook = (): Look => ({
  rise: 0,
  strain: 0,
  band: C.idle,
  bandGlow: 0.35,
  top: C.dark,
  topGlow: 0,
  ring: 0,
  ringColor: C.idle,
  shatterT: -1,
  lockFlash: 0,
})

const now = () => performance.now() / 1000

/** Pillars rise out of the chasm row by row during the intro. */
function introRise(row: number, seed: number) {
  const st = usePath.getState()
  if (st.phase === 'loading') return -22
  if (st.phase !== 'intro') return 0
  const start = st.phaseLength > 6 ? 1 + row * 0.55 + seed * 0.35 : row * 0.12 + seed * 0.15
  const k = Math.min(1, Math.max(0, (now() - st.phaseAt - start) / 1.5))
  const e = 1 - Math.pow(1 - k, 3) + Math.sin(k * Math.PI) * 0.06
  return -22 * (1 - e)
}

function strainFor(seatLocked: boolean, waitingVerdict: boolean) {
  const st = usePath.getState()
  if (!seatLocked || !waitingVerdict) return 0
  switch (st.phase) {
    case 'choosing':
      return 0.25
    case 'stepping':
      return 0.4
    case 'checking':
      return 0.45 + 0.55 * Math.min(1, (now() - st.phaseAt) / CHECK_S)
    case 'reveal':
      return 1
    default:
      return 0
  }
}

function Pillar({
  x,
  z,
  drive,
  interactive,
}: {
  x: number
  z: number
  drive: (look: Look, t: number, seed: number) => void
  interactive?: { row: number; col: number }
}) {
  const group = useRef<THREE.Group>(null)
  const head = useRef<THREE.Group>(null)
  const chunks = useRef<THREE.Group>(null)
  const capMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2b2f3a', roughness: 0.3, metalness: 0.6 }), [])
  const bandMat = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false, side: THREE.DoubleSide }), [])
  const ringMat = useMemo(
    () => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, toneMapped: false, side: THREE.DoubleSide, depthWrite: false }),
    [],
  )
  const seed = useMemo(() => Math.random(), [])
  const dirs = useMemo(
    () => Array.from({ length: 10 }, () => new THREE.Vector3((Math.random() - 0.5) * 3, 0.6 + Math.random() * 2, (Math.random() - 0.5) * 3)),
    [],
  )
  const look = useMemo(blankLook, [])
  const burst = useRef({ shattered: false, locked: 0 })

  useFrame(({ clock }) => {
    const g = group.current
    if (!g || !head.current) return
    const t = clock.elapsedTime
    Object.assign(look, blankLook())
    drive(look, t, seed)

    // Shatter: the head breaks apart, the shaft drops into the deep.
    const sh = look.shatterT
    const gone = sh > 4
    if (sh >= 0 && !burst.current.shattered) {
      burst.current.shattered = true
      if (sh < 0.5) emitSparks(x, 0, z, 70, 1.6)
    }
    if (sh < 0) burst.current.shattered = false
    const drop = sh > 0 ? 0.5 * 9.8 * sh * sh : 0
    // Strain: a creaking shudder and a slow sink.
    const shake = look.strain * look.strain * 0.035
    g.position.set(
      x + Math.sin(t * 47 + seed * 9) * shake,
      look.rise - look.strain * 0.12 - drop * 0.6,
      z + Math.cos(t * 53 + seed * 5) * shake,
    )
    g.rotation.z = sh > 0 ? Math.min(0.7, sh * 0.5) * (seed - 0.5) : Math.sin(t * 31 + seed) * shake * 0.4
    g.visible = !gone && look.rise > -21.5
    head.current.visible = sh < 0
    if (look.strain > 0.2 && Math.random() < look.strain * 0.25) emitSparks(x, look.rise - 0.25, z, 1 + Math.floor(look.strain * 3), 0.6)
    if (look.lockFlash > 0.95 && burst.current.locked < 1) {
      burst.current.locked = 1
      emitSparks(x, 0, z, 30, 0.9)
    }
    if (look.lockFlash === 0) burst.current.locked = 0

    if (chunks.current) {
      chunks.current.visible = sh >= 0 && sh < 2.6
      chunks.current.position.set(x, look.rise, z)
      chunks.current.children.forEach((c, i) => {
        const d = dirs[i]
        const tt = Math.max(0, sh)
        c.position.set(d.x * tt, d.y * tt - 4.9 * tt * tt, d.z * tt)
        c.rotation.set(tt * 4 + i, tt * 3, i)
      })
    }

    const flicker = look.strain > 0 ? 0.75 + 0.25 * Math.sin(t * 40 + seed * 20) * (Math.random() < 0.15 ? -1 : 1) : 1
    bandMat.color.copy(look.band).multiplyScalar(look.bandGlow * flicker + look.lockFlash * 3)
    capMat.emissive.copy(look.lockFlash > 0 ? C.white : look.top)
    capMat.emissiveIntensity = look.topGlow + look.lockFlash * 1.5
    ringMat.color.copy(look.ringColor)
    ringMat.opacity = look.ring
  })

  const onOver = (e: ThreeEvent<PointerEvent>) => {
    if (!interactive) return
    const st = usePath.getState()
    if (st.phase !== 'choosing' || st.row[ME] !== interactive.row || st.locked[ME]) return
    e.stopPropagation()
    st.setHover(interactive.col)
    document.body.style.cursor = 'pointer'
  }
  const onOut = () => {
    if (!interactive) return
    const st = usePath.getState()
    if (st.hover === interactive.col) st.setHover(null)
    document.body.style.cursor = ''
  }
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (!interactive) return
    const st = usePath.getState()
    if (st.phase !== 'choosing' || st.row[ME] !== interactive.row) return
    e.stopPropagation()
    st.pick(interactive.col)
  }

  return (
    <>
      <group ref={group}>
        <mesh geometry={shaftGeo} material={shaftMat} position-y={-0.44 - SHAFT_LEN / 2} castShadow />
        <group ref={head}>
          <mesh geometry={collarGeo} material={collarMat} position-y={-0.28} castShadow />
          <mesh geometry={capGeo} material={capMat} position-y={-0.06} castShadow receiveShadow />
          <mesh geometry={bandGeo} material={bandMat} position-y={-0.07} />
          <mesh geometry={ringGeo} material={ringMat} rotation-x={-Math.PI / 2} position-y={0.004} />
        </group>
        {interactive && (
          <mesh geometry={hitGeo} position-y={-0.4} visible={false} onPointerOver={onOver} onPointerOut={onOut} onClick={onClick} />
        )}
      </group>
      <group ref={chunks} visible={false}>
        {dirs.map((_, i) => (
          <mesh key={i} geometry={i % 3 ? chunkGeo : capGeo} material={i % 3 ? chunkMat : collarMat} scale={i % 3 ? 1 : 0.3} />
        ))}
      </group>
    </>
  )
}

/** One pillar of your 8×5 field: shows only what *you* know. */
function FieldPillar({ row, col }: { row: number; col: number }) {
  const seat = useMemo(() => new THREE.Color(CAST[ME].color), [])
  const drive = (l: Look, t: number, seed: number) => {
    const st = usePath.getState()
    l.rise = introRise(row, seed)
    const myRow = st.row[ME]
    if (!st.runners.includes(ME)) return
    const k = st.known.get(key(row, col))
    const nextRow = myRow === row && myRow < PROWS
    const revealedMe = st.phase === 'reveal' && st.revealAt[ME] > 0
    const waitingPhase = st.phase === 'choosing' || st.phase === 'stepping' || st.phase === 'checking' || (st.phase === 'reveal' && !revealedMe)
    const mineNow = nextRow && st.myPick === col && st.locked[ME] && waitingPhase

    if (isMiss(k)) {
      l.shatterT = st.phase === 'reveal' && st.myStep === col && nextRow && revealedMe ? now() - st.revealAt[ME] - MISS_HANG : 99
      l.strain = l.shatterT < 0 ? 1 : 0
      return
    }
    if (k === 'trail') {
      l.band = C.trail
      l.bandGlow = 2.4
      l.top = C.trail
      l.topGlow = 0.5
      if (row === myRow - 1 && revealedMe) l.lockFlash = Math.max(0, 1 - (now() - st.revealAt[ME]) * 1.6)
      return
    }
    if (k === 'scanSafe' || k === 'scanUnsafe') {
      const c = k === 'scanSafe' ? C.safe : C.bad
      l.band = c
      l.bandGlow = 2.4
      l.top = c
      l.topGlow = 0.6
      l.ring = 0.9
      l.ringColor = c
    }
    if (st.scanning && st.scanning.row === row && st.scanning.col === col) {
      l.band = C.scan
      l.bandGlow = 1.5 + Math.sin(t * 24) * 1.2
      l.top = C.scan
      l.topGlow = 0.6 + Math.sin(t * 24) * 0.4
      l.ring = 1
      l.ringColor = C.scan
    }
    if (!nextRow) {
      if (!k) l.bandGlow = row < myRow ? 0.15 : 0.35
      return
    }
    if (mineNow) {
      l.strain = strainFor(true, !revealedMe)
      l.band = seat
      l.bandGlow = 2.2
      l.top = seat
      l.topGlow = 0.6
      return
    }
    if (st.phase === 'choosing' && !st.locked[ME] && k !== 'scanUnsafe') {
      // Your lantern reads the odds: brighter = more likely safe, from what you know.
      if (!k) {
        const p = myOdds(st)[col]
        l.band = p > 0 ? C.odds : C.dark
        l.bandGlow = p > 0 ? 0.25 + 2.6 * Math.pow(p, 1.3) : 0.1
      }
      if (st.myPick === col) {
        l.ring = 1
        l.ringColor = seat
      } else {
        l.ring = st.hover === col ? 0.85 : 0.15 + 0.08 * Math.sin(t * 2.4 + col * 0.7)
        l.ringColor = C.white
      }
    }
  }
  return <Pillar x={colX(col)} z={rowZ(row)} drive={drive} interactive={{ row, col }} />
}

/** One pillar of an opponent's runway: their row is public, their column isn't (D36). */
function RunwayPillar({ seat, row, x }: { seat: number; row: number; x: number }) {
  const color = useMemo(() => new THREE.Color(CAST[seat].color), [seat])
  const broke = useRef({ round: -1, game: -1 })
  const drive = (l: Look, _t: number, seed: number) => {
    const st = usePath.getState()
    l.rise = introRise(row, seed)
    const r = st.row[seat]
    l.band = color
    if (row < r) {
      l.bandGlow = 1.6
      l.top = color
      l.topGlow = 0.25
      if (row === r - 1 && st.phase === 'reveal' && st.revealAt[seat] > 0 && st.advanced[seat])
        l.lockFlash = Math.max(0, 1 - (now() - st.revealAt[seat]) * 1.6)
      return
    }
    if (row > r) {
      l.bandGlow = 0.3
      return
    }
    // Their next row.
    const revealed = st.phase === 'reveal' && st.revealAt[seat] > 0
    if (revealed && !st.advanced[seat]) {
      l.shatterT = now() - st.revealAt[seat] - MISS_HANG
      l.strain = l.shatterT < 0 ? 1 : 0
      broke.current = { round: st.round, game: st.game }
      return
    }
    if (broke.current.round === st.round && broke.current.game === st.game) {
      // Gone until the next round, when a fresh pillar rises out of the chasm.
      l.shatterT = 99
      return
    }
    if (broke.current.round === st.round - 1 && broke.current.game === st.game && st.phase === 'choosing') {
      const k = Math.min(1, (now() - st.phaseAt) / 1.6)
      l.rise = Math.min(l.rise, -22 * Math.pow(1 - k, 3))
    }
    const on = st.locked[seat] && !revealed && st.phase !== 'results'
    l.strain = strainFor(on, true)
    l.bandGlow = on ? 2 : 0.7
    l.top = color
    l.topGlow = on ? 0.4 : 0.1
  }
  return <Pillar x={x} z={rowZ(row)} drive={drive} />
}

function Runways() {
  const runners = usePath((s) => s.runners)
  return (
    <>
      {runners.map((seat) => {
        const x = runwayOf(seat, runners)
        if (x === null) return null
        return Array.from({ length: PROWS }, (_, r) => <RunwayPillar key={`${seat}-${r}`} seat={seat} row={r} x={x} />)
      })}
    </>
  )
}

// ---- the chasm ---------------------------------------------------------------------------------
const CHASM_DEPTH = 46
/** Dark steel walls with light strips every few metres, so you feel how far down it goes. */
const wallMap = panelTexture(
  256,
  256,
  (ctx) => {
    ctx.fillStyle = '#0d0f15'
    ctx.fillRect(0, 0, 256, 256)
    ctx.strokeStyle = '#05060a'
    ctx.lineWidth = 3
    for (let x = 0; x <= 256; x += 64) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, 256)
      ctx.stroke()
    }
  },
  [6, 10],
)
const stripMap = panelTexture(
  16,
  256,
  (ctx) => {
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, 16, 256)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 120, 16, 6)
  },
  [1, 10],
)

function ChasmWall({ position, rotY, width }: { position: [number, number, number]; rotY: number; width: number }) {
  const mat = useMemo(() => {
    const map = wallMap.clone()
    map.repeat.set(width / 4, CHASM_DEPTH / 4.5)
    const em = stripMap.clone()
    em.repeat.set(1, CHASM_DEPTH / 4.5)
    return new THREE.MeshStandardMaterial({ map, emissiveMap: em, emissive: new THREE.Color('#2f7bff'), roughness: 0.6, metalness: 0.7 })
  }, [width])
  useFrame(({ clock }) => {
    const st = usePath.getState()
    // While the chain decides, light pulses run down the shaft.
    const speed = st.phase === 'checking' ? 0.6 : 0.04
    mat.emissiveMap!.offset.y = (clock.elapsedTime * speed) % 1
    mat.emissiveIntensity = 0.7 + 1.1 * (1 - fx.light) + (st.phase === 'checking' ? 0.8 : 0)
  })
  return (
    <mesh position={position} rotation-y={rotY} material={mat}>
      <planeGeometry args={[width, CHASM_DEPTH]} />
    </mesh>
  )
}

function ChasmFloor() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
        fragmentShader: /* glsl */ `
          uniform float uTime; varying vec2 vUv;
          void main(){
            float d = length(vUv - 0.5) * 2.0;
            float pulse = 0.85 + 0.15 * sin(uTime * 0.8);
            vec3 core = vec3(1.0, 0.32, 0.12) * 1.6 * pulse;
            vec3 rim = vec3(0.25, 0.03, 0.18);
            vec3 col = mix(core, rim, smoothstep(0.0, 0.9, d)) * (1.0 - smoothstep(0.85, 1.0, d));
            gl_FragColor = vec4(col, 1.0);
          }`,
        toneMapped: false,
      }),
    [],
  )
  useFrame(({ clock }) => (mat.uniforms.uTime.value = clock.elapsedTime))
  const w = CHASM_HALF_W * 2
  const d = START_Z - FINISH_Z
  return (
    <>
      <mesh rotation-x={-Math.PI / 2} position={[0, -CHASM_DEPTH + 0.5, (START_Z + FINISH_Z) / 2]} material={mat}>
        <planeGeometry args={[w, d]} />
      </mesh>
      <pointLight position={[0, -24, (START_Z + FINISH_Z) / 2]} color="#ff5a2e" intensity={650} distance={40} decay={1.4} />
    </>
  )
}

/** Fog banks drifting through the chasm, thin enough to see the drop through. */
function FogSheet({ y, speed, opacity, scale }: { y: number; speed: number; opacity: number; scale: number }) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uTime: { value: 0 }, uOpacity: { value: opacity }, uScale: { value: scale }, uLight: { value: 1 } },
        vertexShader: /* glsl */ `
          varying vec3 vWorld;
          void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: /* glsl */ `
          uniform float uTime, uOpacity, uScale, uLight; varying vec3 vWorld;
          float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
            return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
          float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * n(p); p *= 2.03; a *= 0.5; } return v; }
          void main() {
            vec2 p = vWorld.xz * uScale;
            float d = fbm(p + vec2(uTime * 0.05, uTime * 0.02)) * 0.7 + fbm(p * 1.9 - vec2(uTime * 0.03, 0.0)) * 0.4;
            float a = smoothstep(0.55, 1.0, d) * uOpacity;
            vec3 col = mix(vec3(0.05, 0.06, 0.1), vec3(0.32, 0.3, 0.42), d) * (0.5 + 0.6 * uLight);
            gl_FragColor = vec4(col, a);
          }`,
      }),
    [opacity, scale],
  )
  useFrame(({ clock }) => {
    mat.uniforms.uTime.value = clock.elapsedTime * speed
    mat.uniforms.uLight.value = fx.light
  })
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, y, (START_Z + FINISH_Z) / 2]} material={mat} renderOrder={2}>
      <planeGeometry args={[CHASM_HALF_W * 2, START_Z - FINISH_Z]} />
    </mesh>
  )
}

function Chasm() {
  const w = CHASM_HALF_W * 2
  const d = START_Z - FINISH_Z
  const zc = (START_Z + FINISH_Z) / 2
  const y = -0.6 - CHASM_DEPTH / 2
  return (
    <>
      <ChasmWall position={[-CHASM_HALF_W, y, zc]} rotY={Math.PI / 2} width={d} />
      <ChasmWall position={[CHASM_HALF_W, y, zc]} rotY={-Math.PI / 2} width={d} />
      <ChasmWall position={[0, y, START_Z]} rotY={Math.PI} width={w} />
      <ChasmWall position={[0, y, FINISH_Z]} rotY={0} width={w} />
      <ChasmFloor />
      <FogSheet y={-3} speed={1} opacity={0.35} scale={0.16} />
      <FogSheet y={-11} speed={0.7} opacity={0.5} scale={0.1} />
      <FogSheet y={-24} speed={0.5} opacity={0.55} scale={0.07} />
    </>
  )
}

// ---- platforms, gantry, arch -------------------------------------------------------------------
function Platform({ z0, z1, finish }: { z0: number; z1: number; finish?: boolean }) {
  const w = CHASM_HALF_W * 2 + 1
  const depth = Math.abs(z1 - z0)
  const zc = (z0 + z1) / 2
  const edgeZ = finish ? Math.max(z0, z1) : Math.min(z0, z1)
  const strip = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(({ clock }) => {
    if (strip.current) strip.current.color.set(finish ? '#ffd34d' : '#38e1ff').multiplyScalar(0.7 + 1.2 * fx.light + 0.25 * Math.sin(clock.elapsedTime * 2))
  })
  return (
    <group>
      <mesh position={[0, -0.6, zc]} receiveShadow castShadow>
        <boxGeometry args={[w, 1.2, depth]} />
        <meshStandardMaterial color="#12151d" metalness={0.65} roughness={0.32} />
      </mesh>
      <mesh position={[0, 0.006, edgeZ + (finish ? -0.14 : 0.14)]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[w, 0.14]} />
        <meshBasicMaterial ref={strip} toneMapped={false} />
      </mesh>
      {/* Hazard edge facing the drop. */}
      <mesh position={[0, -0.6, edgeZ + (finish ? 0.002 : -0.002)]} rotation-y={finish ? 0 : Math.PI} material={hazardMat}>
        <planeGeometry args={[w, 1.2]} />
      </mesh>
    </group>
  )
}

const hazardMat = new THREE.MeshStandardMaterial({
  map: panelTexture(
    128,
    32,
    (ctx) => {
      ctx.fillStyle = '#121318'
      ctx.fillRect(0, 0, 128, 32)
      ctx.fillStyle = '#7a5d12'
      for (let x = -32; x < 160; x += 32) {
        ctx.beginPath()
        ctx.moveTo(x, 32)
        ctx.lineTo(x + 16, 32)
        ctx.lineTo(x + 32, 0)
        ctx.lineTo(x + 16, 0)
        ctx.closePath()
        ctx.fill()
      }
    },
    [14, 1],
  ),
  metalness: 0.5,
  roughness: 0.55,
})

export const GANTRY_Y = 10.6
const RAIL_Z0 = START_Z + 3.4
const RAIL_Z1 = FINISH_Z - 3.4
/** Field rails: your trolley bridge rides on these. */
export const FIELD_RAIL_X = (PCOLS * COL_GAP) / 2 + 0.6

const steel = new THREE.MeshStandardMaterial({ color: '#1c2029', metalness: 0.85, roughness: 0.35 })

function Gantry() {
  const runners = usePath((s) => s.runners)
  const xs = runners.map((s) => runwayOf(s, runners)).filter((x): x is number => x !== null)
  if (runners.includes(ME)) xs.push(-FIELD_RAIL_X, FIELD_RAIL_X)
  const len = RAIL_Z0 - RAIL_Z1
  const zc = (RAIL_Z0 + RAIL_Z1) / 2
  const towerX = CHASM_HALF_W + 0.9
  return (
    <group>
      {[-1, 1].flatMap((sx) =>
        [RAIL_Z0, RAIL_Z1].map((z) => (
          <mesh key={`${sx}-${z}`} position={[sx * towerX, GANTRY_Y / 2, z]} material={steel} castShadow>
            <boxGeometry args={[0.55, GANTRY_Y + 0.6, 0.55]} />
          </mesh>
        )),
      )}
      {[RAIL_Z0, RAIL_Z1].map((z) => (
        <mesh key={z} position={[0, GANTRY_Y + 0.35, z]} material={steel}>
          <boxGeometry args={[towerX * 2 + 0.6, 0.5, 0.5]} />
        </mesh>
      ))}
      {xs.map((x) => (
        <mesh key={x} position={[x, GANTRY_Y + 0.1, zc]} material={steel}>
          <boxGeometry args={[0.2, 0.24, len]} />
        </mesh>
      ))}
    </group>
  )
}

function FinishArch() {
  const glow = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(({ clock }) => {
    const st = usePath.getState()
    const across = st.runners.some((s) => st.row[s] === PROWS)
    if (glow.current) glow.current.color.setRGB(1, 0.78, 0.25).multiplyScalar((across ? 2.4 : 1.1) + 0.3 * Math.sin(clock.elapsedTime * 3))
  })
  const z = FINISH_Z - 2.4
  const half = CHASM_HALF_W - 0.4
  return (
    <group position={[0, 0, z]}>
      <pointLight position={[0, 4.5, 1]} color="#ffd38a" intensity={60} distance={16} decay={1.3} />
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * half, 3, 0]} material={steel} castShadow>
          <boxGeometry args={[0.45, 6, 0.45]} />
        </mesh>
      ))}
      <mesh position={[0, 6.1, 0]} material={steel}>
        <boxGeometry args={[half * 2 + 0.6, 0.5, 0.5]} />
      </mesh>
      <mesh position={[0, 5.78, 0.26]}>
        <planeGeometry args={[half * 2, 0.16]} />
        <meshBasicMaterial ref={glow} toneMapped={false} />
      </mesh>
    </group>
  )
}

/** After Game 2: the path is publicly decrypted and lit row by row (the fairness proof). */
function PathReveal() {
  const group = useRef<THREE.Group>(null)
  useFrame(() => {
    const st = usePath.getState()
    const g = group.current
    if (!g) return
    // Nobody to show it to on the field when you're watching: the field isn't on the set.
    g.visible = !!st.shownPath && !watching(st.runners)
    if (!g.visible) return
    const since = now() - st.phaseAt
    g.children.forEach((m, i) => {
      const row = Math.floor(i / SAFE_W)
      const col = st.shownPath![row] + (i % SAFE_W)
      m.position.set(colX(col), 0.03, rowZ(row))
      const on = Math.min(1, Math.max(0, (since - 3 - row * 0.6) * 2))
      ;((m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = on * 0.85
    })
  })
  return (
    <group ref={group}>
      {Array.from({ length: PROWS * SAFE_W }, (_, i) => (
        <mesh key={i} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[CAP_R * 0.8, 6]} />
          <meshBasicMaterial color="#5cf08a" transparent opacity={0} toneMapped={false} depthWrite={false} />
        </mesh>
      ))}
    </group>
  )
}

/**
 * Your hints, where only you can see them: over each pillar that crumbled under you in the row
 * you're on, an arrow points to the side the path is on.
 */
const arrowGeo = new THREE.ConeGeometry(0.2, 0.46, 3)
const arrowMat = new THREE.MeshBasicMaterial({ color: '#38e1ff', toneMapped: false, transparent: true, opacity: 0.95 })
function HintArrows() {
  const group = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const g = group.current
    if (!g) return
    const st = usePath.getState()
    const row = st.row[ME]
    const show = row >= 0 && row < PROWS && (st.phase === 'choosing' || st.phase === 'results') && !st.shownPath
    g.children.forEach((m, col) => {
      const k = show ? st.known.get(key(row, col)) : undefined
      m.visible = k === 'left' || k === 'right'
      if (!m.visible) return
      const dir = k === 'right' ? 1 : -1
      m.position.set(colX(col) + dir * (0.12 + 0.1 * Math.sin(clock.elapsedTime * 4)), 0.5, rowZ(row))
      m.rotation.set(0, 0, (-dir * Math.PI) / 2)
    })
  })
  return (
    <group ref={group}>
      {Array.from({ length: PCOLS }, (_, c) => (
        <mesh key={c} geometry={arrowGeo} material={arrowMat} visible={false} />
      ))}
    </group>
  )
}

export function PathField() {
  // The 8×5 field is yours alone (it shows what you know). Watching, the runways take its place.
  const mine = usePath((s) => !watching(s.runners))
  return (
    <group>
      {mine && Array.from({ length: PROWS }, (_, r) => Array.from({ length: PCOLS }, (_, c) => <FieldPillar key={`${r}-${c}`} row={r} col={c} />))}
      <Runways />
      <Chasm />
      <Platform z0={START_Z} z1={START_Z + 3.8} />
      <Platform z0={FINISH_Z - 3.8} z1={FINISH_Z} finish />
      <Gantry />
      <FinishArch />
      <PathReveal />
      {mine && <HintArrows />}
      <Sparks />
    </group>
  )
}
