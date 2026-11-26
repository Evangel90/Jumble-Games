import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { SpotLight } from '@react-three/drei'
import * as THREE from 'three'
import { fx } from './fx'
import { LedWalls } from './LedWalls'
import { setConeOpacity } from './cone'

/**
 * The Jumble Dome: a tiered bowl that falls into darkness, a crowd of a few thousand
 * shader-driven spectators, a lighting truss with moving heads, and the LED walls.
 */

const BOWL_INNER = 17
const TIERS = 11
const TIER_DEPTH = 1.7
const TIER_RISE = 1.05

function Bowl() {
  const geo = useMemo(() => {
    // Stepped profile revolved around Y.
    const pts: THREE.Vector2[] = [new THREE.Vector2(BOWL_INNER - 0.5, -0.5)]
    for (let i = 0; i < TIERS; i++) {
      const r = BOWL_INNER + i * TIER_DEPTH
      const y = 0.6 + i * TIER_RISE
      pts.push(new THREE.Vector2(r, y), new THREE.Vector2(r + TIER_DEPTH, y))
    }
    pts.push(new THREE.Vector2(BOWL_INNER + TIERS * TIER_DEPTH, 30))
    return new THREE.LatheGeometry(pts, 96)
  }, [])
  return (
    <mesh geometry={geo} receiveShadow>
      <meshStandardMaterial color="#0b0d14" roughness={0.9} metalness={0.1} side={THREE.DoubleSide} />
    </mesh>
  )
}

const crowdVertex = /* glsl */ `
  attribute float aSeed;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uMood;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vSeed;
  void main() {
    vUv = uv;
    vColor = aColor;
    vSeed = aSeed;
    vec4 center = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float energy = uMood * (0.35 + 0.65 * fract(aSeed * 7.13));
    float bounce = energy * pow(abs(sin(uTime * (5.0 + aSeed * 3.0) + aSeed * 40.0)), 2.0) * 0.22;
    float sway = sin(uTime * 1.1 + aSeed * 20.0) * 0.05;
    vec4 mv = viewMatrix * (center + vec4(0.0, bounce, 0.0, 0.0));
    mv.xy += vec2(position.x + sway * position.y, position.y);
    gl_Position = projectionMatrix * mv;
  }
`

const crowdFragment = /* glsl */ `
  uniform float uLight;
  uniform float uMood;
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vSeed;
  float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
  void main() {
    vec2 p = vUv - vec2(0.5, 0.0);
    // Head + shoulders/torso silhouette.
    float head = length(p - vec2(0.0, 0.80)) - 0.12;
    float body = sdBox(p - vec2(0.0, 0.36), vec2(0.2 - p.y * 0.08, 0.3)) - 0.06;
    float d = min(head, body);
    // Arms up when the crowd is hyped.
    float armsUp = step(0.45, uMood * fract(vSeed * 3.7) * 1.6);
    float armL = sdBox(p - vec2(-0.27, 0.78), vec2(0.045, 0.2));
    float armR = sdBox(p - vec2(0.27, 0.78), vec2(0.045, 0.2));
    d = min(d, mix(1.0, min(armL, armR), armsUp));
    // Phone lights in the dark: a few spectators hold up a torch.
    float phone = 0.0;
    if (fract(vSeed * 13.1) < 0.16) {
      float twinkle = 0.6 + 0.4 * sin(uTime * 3.0 + vSeed * 50.0);
      phone = smoothstep(0.07, 0.0, length(p - vec2(0.22, 0.95))) * (1.0 - uLight) * twinkle;
    }
    if (d > 0.0 && phone < 0.02) discard;
    vec3 base = vColor * (0.05 + 0.55 * uLight);
    vec3 col = mix(base, vec3(1.0, 0.97, 0.9) * 6.0, clamp(phone * 1.5, 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`

const CROWD_PALETTE = ['#2b3a55', '#55304a', '#3d4a3a', '#5a4a33', '#2f2f3f', '#6b2e3a', '#2c4f5f', '#4b3b63', '#707070']

function Crowd() {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const { geometry, material, count } = useMemo(() => {
    const transforms: THREE.Matrix4[] = []
    for (let i = 0; i < TIERS; i++) {
      for (let lane = 0; lane < 2; lane++) {
        const r = BOWL_INNER + i * TIER_DEPTH + 0.45 + lane * 0.75
        const y = 0.6 + i * TIER_RISE + lane * 0.02
        const n = Math.floor((Math.PI * 2 * r) / 0.62)
        for (let k = 0; k < n; k++) {
          if (Math.random() < 0.07) continue // empty seats
          const a = (k / n) * Math.PI * 2 + lane * 0.02 + (Math.random() - 0.5) * 0.01
          const s = 0.85 + Math.random() * 0.25
          transforms.push(new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), new THREE.Quaternion(), new THREE.Vector3(s, s, s)))
        }
      }
    }
    const g = new THREE.PlaneGeometry(0.62, 1.05).translate(0, 0.52, 0)
    const seeds = new Float32Array(transforms.length)
    const colors = new Float32Array(transforms.length * 3)
    const c = new THREE.Color()
    transforms.forEach((_, i) => {
      seeds[i] = Math.random()
      c.set(CROWD_PALETTE[Math.floor(Math.random() * CROWD_PALETTE.length)]).multiplyScalar(0.7 + Math.random() * 0.6)
      colors.set([c.r, c.g, c.b], i * 3)
    })
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1))
    g.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3))
    const m = new THREE.ShaderMaterial({
      vertexShader: crowdVertex,
      fragmentShader: crowdFragment,
      uniforms: { uTime: { value: 0 }, uMood: { value: 0.4 }, uLight: { value: 1 } },
    })
    g.userData.transforms = transforms
    return { geometry: g, material: m, count: transforms.length }
  }, [])

  useFrame(({ clock }) => {
    const im = mesh.current
    if (im && !im.userData.ready) {
      const ts = geometry.userData.transforms as THREE.Matrix4[]
      ts.forEach((m, i) => im.setMatrixAt(i, m))
      im.instanceMatrix.needsUpdate = true
      im.userData.ready = true
    }
    material.uniforms.uTime.value = clock.elapsedTime
    material.uniforms.uMood.value = fx.mood
    material.uniforms.uLight.value = Math.min(1, fx.light + fx.flash * 0.3)
  })

  return <instancedMesh ref={mesh} args={[geometry, material, count]} frustumCulled={false} />
}

const TRUSS_Y = 15
const MOVERS = [
  { color: '#ff3d8b', a: 0.0 },
  { color: '#38e1ff', a: 1.05 },
  { color: '#ffd34d', a: 2.1 },
  { color: '#ff3d8b', a: 3.15 },
  { color: '#38e1ff', a: 4.2 },
  { color: '#9a6bff', a: 5.25 },
]

function Mover({ color, a }: { color: string; a: number }) {
  const light = useRef<THREE.SpotLight>(null)
  const target = useMemo(() => new THREE.Object3D(), [])
  const r = 10
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const sweep = fx.mood
    target.position.set(Math.sin(t * 0.35 + a * 2) * (3 + sweep * 9), 0, Math.cos(t * 0.27 + a) * (3 + sweep * 7))
    target.updateMatrixWorld()
    if (light.current) light.current.intensity = 900 * fx.light * (0.35 + 0.65 * fx.mood)
    setConeOpacity(light.current, 0.55 * Math.min(1, fx.light * 1.3))
  })
  return (
    <>
      <primitive object={target} />
      <SpotLight
        ref={light}
        position={[Math.cos(a) * r, TRUSS_Y, Math.sin(a) * r]}
        target={target}
        color={color}
        angle={0.22}
        penumbra={0.6}
        distance={40}
        attenuation={22}
        anglePower={5}
        opacity={0.55}
        radiusTop={0.25}
        radiusBottom={4}
      />
    </>
  )
}

function Truss() {
  const geo = useMemo(() => new THREE.TorusGeometry(10, 0.22, 6, 64), [])
  const led = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(() => {
    if (led.current) led.current.color.setRGB(0.25 + 1.4 * fx.light, 0.35 + 1.4 * fx.light, 0.6 + 1.6 * fx.light)
  })
  return (
    <group position={[0, TRUSS_Y + 0.4, 0]} rotation-x={Math.PI / 2}>
      <mesh geometry={geo}>
        <meshStandardMaterial color="#1b1e27" metalness={0.8} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0, 0.3]}>
        <torusGeometry args={[10, 0.05, 4, 96]} />
        <meshBasicMaterial ref={led} toneMapped={false} />
      </mesh>
    </group>
  )
}

/** Global light levels: hemisphere fill + environment intensity follow fx.light. */
function Ambient() {
  const hemi = useRef<THREE.HemisphereLight>(null)
  const key = useRef<THREE.SpotLight>(null)
  const scene = useThree((s) => s.scene)
  useFrame(() => {
    const l = fx.light + fx.flash * 0.6
    if (hemi.current) hemi.current.intensity = 0.06 + 0.5 * l
    if (key.current) key.current.intensity = 1400 * l
    scene.environmentIntensity = 0.08 + 0.7 * l
  })
  return (
    <>
      <hemisphereLight ref={hemi} args={['#8fa2ff', '#140a10', 0.5]} />
      <spotLight
        ref={key}
        position={[3, 16, 9]}
        angle={0.42}
        penumbra={0.6}
        castShadow
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
        shadow-mapSize={[2048, 2048]}
        color="#fff1e0"
      />
    </>
  )
}

export function Dome() {
  return (
    <>
      <Ambient />
      <Bowl />
      <Crowd />
      <Truss />
      {MOVERS.map((m, i) => (
        <Mover key={i} {...m} />
      ))}
      <LedWalls />
    </>
  )
}
