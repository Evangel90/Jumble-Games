import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { SpotLight } from '@react-three/drei'
import * as THREE from 'three'
import { CROWD_DUR, crowd, crowdClock, fx } from './fx'
import { CrowdDirector } from './CrowdDirector'
import { LedWalls, type LedDraw } from './LedWalls'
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

/*
 * The crowd: one instanced billboard per spectator, drawn as a signed-distance silhouette in
 * the fragment shader (head, hair or cap, neck, torso, two jointed arms, face). The vertex
 * shader poses each person once per frame from the reaction pulses in fx.ts (`crowd`), with
 * a per-person delay (plus a little more per tier) so every reaction ripples up the stands.
 */
const QW = 0.8
const QH = 1.35

const crowdVertex = /* glsl */ `
  attribute float aSeed;
  attribute vec3 aColor;
  attribute vec3 aSkin;
  attribute vec3 aHair;
  uniform float uTime;
  uniform float uMood;
  uniform float uLight;
  uniform float uTense;
  uniform vec4 uCheer;
  uniform vec4 uGasp;
  uniform vec4 uMurmur;
  uniform vec4 uApplause;
  uniform vec4 uWave;
  uniform vec4 uOvation;
  varying vec2 vUv;
  varying vec3 vColor;
  varying vec3 vSkin;
  varying vec3 vHair;
  varying float vSeed;
  varying vec4 vArmL;   // elbow.xy, hand.xy (quad space, metres)
  varying vec4 vArmR;
  varying vec4 vHead;   // centre.xy, mouth open, hands-up amount
  varying float vPhone; // torch held up (dark phases)

  float h1(float n) { return fract(sin(n * 91.345) * 47453.13); }

  float env(vec4 p, float delay) {
    float dt = uTime - p.x - delay;
    if (dt < 0.0) return 0.0;
    return p.y * smoothstep(0.0, 0.35, dt) * (1.0 - smoothstep(p.z, p.z + p.w, dt));
  }

  void main() {
    vUv = uv;
    vColor = aColor;
    vSkin = aSkin;
    vHair = aHair;
    vSeed = aSeed;
    vec4 center = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float t = uTime;

    // How much this person throws themselves into it, and how late they are.
    float keen = 0.45 + 0.55 * h1(aSeed * 3.1);
    float delay = h1(aSeed * 5.3) * 0.45 + max(0.0, length(center.xz) - 17.0) * 0.018;

    float wC = env(uCheer, delay) * keen;
    float wG = env(uGasp, delay * 0.5) * (0.55 + 0.45 * keen);
    float wM = env(uMurmur, delay) * step(0.35, h1(aSeed * 7.7));
    float wA = env(uApplause, delay) * (0.6 + 0.4 * keen);
    float wO = env(uOvation, delay) * (0.75 + 0.25 * keen);
    // The wave: a crest travelling round the bowl, starting on the far side.
    float ang = atan(center.z, center.x);
    float crest = -1.5708 + (t - uWave.x) * 1.3;
    float dA = mod(ang - crest + 3.14159, 6.28318) - 3.14159;
    float wW = env(uWave, 0.0) * exp(-dA * dA / 0.09);
    float wT = uTense * (0.7 + 0.3 * keen);

    // Idle life from the general mood: some wave their arms, some clap along.
    float pick = h1(aSeed * 3.7);
    float moodUp = smoothstep(0.55, 0.95, uMood) * step(pick, 0.3) * smoothstep(0.2, 0.8, sin(t * 0.7 + aSeed * 31.0));
    float moodClap = smoothstep(0.6, 1.0, uMood) * step(0.3, pick) * step(pick, 0.55);
    // In the dark, torch-holders hold their phone up.
    float phone = step(h1(aSeed * 13.1), 0.16) * smoothstep(0.6, 0.15, uLight);
    vPhone = phone;

    float up = clamp(wO + wW, 0.0, 1.0);
    // Any big moment breaks the tension.
    wT *= 1.0 - min(1.0, wC + wG + up + wA);
    float wsum = wC + wG + wM + wA + up + wT + moodUp + moodClap;
    float norm = max(1.0, wsum);
    float rest = 1.0 - min(1.0, wsum);

    // ---- arms (right side; the left mirrors it with its own timing) ----
    float wav = sin(t * (7.0 + 3.0 * h1(aSeed)) + aSeed * 40.0);
    float clap = abs(sin(t * (8.0 + 2.0 * h1(aSeed * 2.0)) + aSeed * 30.0));
    bool onHead = h1(aSeed * 17.0) < 0.55;
    vec2 gE = onHead ? vec2(0.27, 0.88) : vec2(0.2, 0.6);
    vec2 gH = onHead ? vec2(0.08, 0.97) : vec2(0.035, 0.8);
    float mg = sin(t * 4.0 + aSeed * 9.0);

    vec4 R = vec4(0.2, 0.5, 0.17, 0.33) * rest
      + (vec4(0.25, 0.93, 0.2 + 0.06 * wav, 1.15) * (wC + moodUp)
      + vec4(gE, gH) * wG
      + vec4(0.24, 0.55, 0.12 + 0.05 * mg, 0.62 + 0.05 * sin(t * 3.0 + aSeed)) * wM
      + vec4(0.21, 0.55, 0.025 + 0.06 * clap, 0.66) * (wA + moodClap)
      + vec4(0.2, 0.95, 0.14 + 0.04 * wav, 1.2) * up
      + vec4(0.19, 0.52, 0.03, 0.72) * wT) / norm;
    float wav2 = sin(t * (7.0 + 3.0 * h1(aSeed)) + aSeed * 40.0 + 1.9);
    vec4 L = vec4(0.2, 0.5, 0.17, 0.33) * (rest + wM / norm)
      + (vec4(0.25, 0.93, 0.2 + 0.06 * wav2, 1.15) * (wC + moodUp)
      + vec4(gE, gH) * wG
      + vec4(0.21, 0.55, 0.025 + 0.06 * clap, 0.66) * (wA + moodClap)
      + vec4(0.2, 0.95, 0.14 + 0.04 * wav2, 1.2) * up
      + vec4(0.19, 0.52, 0.03, 0.72) * wT) / norm;
    // Phone up: the right hand only.
    R = mix(R, vec4(0.24, 0.9, 0.2, 1.08), phone * (1.0 - min(1.0, wsum)));
    vArmR = R;
    vArmL = vec4(-L.x, L.y, -L.z, L.w);

    // ---- head ----
    float headX = 0.03 * wM * sin(t * 1.3 + aSeed * 12.0);
    float headY = 0.86 - 0.035 * wT + 0.02 * wG;
    vHead = vec4(headX, headY, clamp(max(max(wC, up), wG * 1.3), 0.0, 1.0), clamp(wC + up, 0.0, 1.0));

    // ---- body: jumping, standing, leaning in ----
    float hop = pow(abs(sin(t * (5.5 + 2.0 * h1(aSeed * 4.0)) + aSeed * 40.0)), 2.0);
    float energy = uMood * (0.35 + 0.65 * keen);
    float lift = hop * (wC * 0.16 + up * 0.1 + energy * 0.06)
      + up * 0.12 + wC * 0.05 + wG * 0.04 - wT * 0.04;
    float sway = sin(t * 1.1 + aSeed * 20.0) * 0.04 * (1.0 - wT);
    vec4 mv = viewMatrix * (center + vec4(0.0, lift, 0.0, 0.0));
    mv.xy += vec2(position.x + sway * position.y, position.y);
    gl_Position = projectionMatrix * mv;
  }
`

const crowdFragment = /* glsl */ `
  uniform float uLight;
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vColor;
  varying vec3 vSkin;
  varying vec3 vHair;
  varying float vSeed;
  varying vec4 vArmL;
  varying vec4 vArmR;
  varying vec4 vHead;
  varying float vPhone;

  float h1(float n) { return fract(sin(n * 91.345) * 47453.13); }
  float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
  float sdSeg(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
  }

  void main() {
    float wide = 0.88 + 0.3 * h1(vSeed * 2.3);
    vec2 q = vec2((vUv.x - 0.5) * ${QW.toFixed(2)} / wide, vUv.y * ${QH.toFixed(2)});
    vec2 hc = vHead.xy;

    // ---- silhouette parts ----
    float head = length((q - hc) * vec2(1.0, 0.9)) - 0.085;
    float neck = sdBox(q - vec2(hc.x * 0.5, 0.74), vec2(0.034, 0.05));
    float hw = mix(0.145, 0.19, clamp(q.y / 0.68, 0.0, 1.0));
    float torso = sdBox(q - vec2(0.0, 0.35), vec2(hw - 0.04, 0.33)) - 0.045;
    vec2 sR = vec2(0.16, 0.69), sL = vec2(-0.16, 0.69);
    float upR = sdSeg(q, sR, vArmR.xy) - 0.047;
    float loR = sdSeg(q, vArmR.xy, vArmR.zw) - 0.039;
    float upL = sdSeg(q, sL, vArmL.xy) - 0.047;
    float loL = sdSeg(q, vArmL.xy, vArmL.zw) - 0.039;
    float hands = min(length(q - vArmR.zw), length(q - vArmL.zw)) - 0.042;

    // Hair styles: 0 short, 1 long, 2 cap, 3 buzz.
    float style = floor(h1(vSeed * 6.1) * 4.0);
    float hair = 1.0;
    if (style < 0.5) hair = max(head - 0.012, -(q.y - hc.y - 0.02));
    else if (style < 1.5) {
      float face = length((q - hc - vec2(0.0, -0.015)) * vec2(1.0, 0.82)) - 0.068;
      hair = min(max(head - 0.014, -(q.y - hc.y - 0.0)), max(sdBox(q - vec2(hc.x, hc.y - 0.07), vec2(0.1, 0.085)) - 0.01, -face));
    }
    else if (style < 2.5) hair = min(max(head - 0.016, -(q.y - hc.y - 0.03)), sdBox(q - hc - vec2(0.06, 0.03), vec2(0.07, 0.011)));
    else hair = max(head - 0.006, -(q.y - hc.y - 0.045));

    float body = min(min(torso, neck), min(min(upR, upL), min(loR, loL)));
    float d = min(min(body, min(head, hands)), hair);

    // ---- props ----
    float kind = h1(vSeed * 23.0);
    float raised = vHead.w;
    vec3 propCol = vec3(0.0);
    float prop = 1.0;
    float glow = 0.0;
    vec3 bright = h1(vSeed * 29.0) < 0.33 ? vec3(1.0, 0.82, 0.2) : h1(vSeed * 29.0) < 0.66 ? vec3(1.0, 0.24, 0.55) : vec3(0.22, 0.88, 1.0);
    if (kind < 0.05) {
      // Foam hand on the right.
      vec2 f = vArmR.zw + vec2(0.0, 0.08);
      prop = min(sdBox(q - f, vec2(0.05, 0.065)) - 0.02, sdBox(q - f - vec2(-0.01, 0.1), vec2(0.016, 0.06)) - 0.01);
      propCol = bright;
    } else if (kind < 0.09 && raised > 0.35) {
      // A sign held over the head with both hands.
      vec2 c = vec2(0.0, max(vArmR.w, vArmL.w) + 0.06);
      prop = sdBox(q - c, vec2(0.21, 0.085));
      float stripe = step(0.5, fract((q.y - c.y) * 22.0)) * step(abs(q.x - c.x), 0.16) * step(abs(q.y - c.y), 0.05);
      propCol = mix(vec3(0.95, 0.93, 0.86), bright * 0.8, stripe);
    } else if (kind < 0.18) {
      // A glow stick.
      prop = sdSeg(q, vArmR.zw, vArmR.zw + vec2(0.03, 0.12)) - 0.016;
      propCol = bright;
      glow = 1.0;
    }
    float torch = 0.0;
    if (vPhone > 0.01) {
      float twinkle = 0.65 + 0.35 * sin(uTime * 3.0 + vSeed * 50.0);
      torch = smoothstep(0.05, 0.0, length(q - vArmR.zw - vec2(0.0, 0.05))) * vPhone * twinkle;
    }
    if (min(d, prop) > 0.0 && torch < 0.02) discard;

    // ---- colour ----
    float light = 0.05 + 0.6 * uLight;
    vec3 col;
    bool twoTone = h1(vSeed * 41.0) < 0.5;
    bool shortSleeve = h1(vSeed * 43.0) < 0.4;
    if (prop <= 0.0) {
      col = propCol * (glow > 0.5 ? (1.4 + 3.5 * (1.0 - uLight)) : light * 1.6);
    } else if (hair <= 0.0) {
      col = (style > 1.5 && style < 2.5 ? bright * 0.7 : vHair) * light;
    } else if (head <= 0.0) {
      col = vSkin * light;
      // Face: eyes and a mouth that opens on a cheer or a gasp.
      vec2 f = q - hc;
      float eyes = length(vec2(abs(f.x) - 0.03, f.y - 0.008)) - 0.011;
      float mouth = length((f - vec2(0.0, -0.042)) / vec2(0.026, 0.007 + 0.02 * vHead.z)) - 1.0;
      if (eyes < 0.0) col = vec3(0.04) * light;
      if (mouth < 0.0) col = vec3(0.25, 0.05, 0.05) * light;
      col *= 1.0 - 0.35 * smoothstep(0.03, 0.085, length(f * vec2(1.4, 1.0)));
    } else if (hands <= 0.0 || (shortSleeve && min(loR, loL) <= 0.0) || neck <= 0.0) {
      col = vSkin * light * 0.92;
    } else {
      col = vColor * light;
      // Two-tone top: an open jacket over a lighter shirt.
      if (twoTone && torso <= 0.0 && q.y > 0.46 && abs(q.x) < (q.y - 0.46) * 0.32) col = mix(vec3(0.7), vColor.gbr, 0.5) * light;
      // A darker band at the waist: trousers / belt line.
      if (q.y < 0.08) col *= 0.55;
      // Round the torso so it reads as a body, not a cut-out.
      col *= 1.0 - 0.45 * pow(clamp(abs(q.x) / 0.2, 0.0, 1.0), 2.0);
    }
    // Lit from above, darker towards the seat; edges fall off for volume.
    col *= mix(0.55, 1.12, smoothstep(0.05, 0.95, q.y));
    col *= 1.0 - 0.3 * smoothstep(-0.03, 0.0, min(d, prop));
    col = mix(col, vec3(1.0, 0.97, 0.9) * 6.0, clamp(torch * 1.5, 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`

const CROWD_PALETTE = ['#2b3a55', '#55304a', '#3d4a3a', '#5a4a33', '#2f2f3f', '#6b2e3a', '#2c4f5f', '#4b3b63', '#707070', '#7a6a50', '#294a7a', '#7a2f2f', '#d8d4cc', '#1c1c22']
const SKIN = ['#f1c7a8', '#e0ac88', '#c68a62', '#a46b45', '#7d4e30', '#5a3823', '#3f271a']
const HAIR = ['#1b1512', '#2b1d14', '#4a3020', '#6b4a2b', '#a37a45', '#c9b08a', '#7a7a7a', '#2a2a30']
const pickOf = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)]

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
          // A few kids among the adults.
          const s = Math.random() < 0.06 ? 0.7 + Math.random() * 0.08 : 0.88 + Math.random() * 0.22
          transforms.push(new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), new THREE.Quaternion(), new THREE.Vector3(s, s, s)))
        }
      }
    }
    const g = new THREE.PlaneGeometry(QW, QH).translate(0, QH / 2 - 0.08, 0)
    const seeds = new Float32Array(transforms.length)
    const colors = new Float32Array(transforms.length * 3)
    const skins = new Float32Array(transforms.length * 3)
    const hairs = new Float32Array(transforms.length * 3)
    const c = new THREE.Color()
    transforms.forEach((_, i) => {
      seeds[i] = Math.random()
      c.set(pickOf(CROWD_PALETTE)).multiplyScalar(0.7 + Math.random() * 0.6)
      colors.set([c.r, c.g, c.b], i * 3)
      c.set(pickOf(SKIN))
      skins.set([c.r, c.g, c.b], i * 3)
      c.set(pickOf(HAIR))
      hairs.set([c.r, c.g, c.b], i * 3)
    })
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1))
    g.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3))
    g.setAttribute('aSkin', new THREE.InstancedBufferAttribute(skins, 3))
    g.setAttribute('aHair', new THREE.InstancedBufferAttribute(hairs, 3))
    const pulse = () => ({ value: new THREE.Vector4(-99, 0, 1, 1) })
    const m = new THREE.ShaderMaterial({
      vertexShader: crowdVertex,
      fragmentShader: crowdFragment,
      uniforms: {
        uTime: { value: 0 },
        uMood: { value: 0.4 },
        uLight: { value: 1 },
        uTense: { value: 0 },
        uCheer: pulse(),
        uGasp: pulse(),
        uMurmur: pulse(),
        uApplause: pulse(),
        uWave: pulse(),
        uOvation: pulse(),
      },
    })
    g.userData.transforms = transforms
    return { geometry: g, material: m, count: transforms.length }
  }, [])

  useFrame((_, dtRaw) => {
    const im = mesh.current
    if (im && !im.userData.ready) {
      const ts = geometry.userData.transforms as THREE.Matrix4[]
      ts.forEach((m, i) => im.setMatrixAt(i, m))
      im.instanceMatrix.needsUpdate = true
      im.userData.ready = true
    }
    const dt = Math.min(dtRaw, 0.1)
    const u = material.uniforms
    u.uTime.value = crowdClock()
    u.uMood.value = fx.mood
    u.uLight.value = Math.min(1, fx.light + fx.flash * 0.3)
    crowd.tenseLevel += (crowd.tense - crowd.tenseLevel) * (1 - Math.exp(-dt * 2.2))
    u.uTense.value = crowd.tenseLevel
    const set = (name: string, k: keyof typeof CROWD_DUR) => {
      const p = crowd[k]
      ;(u[name].value as THREE.Vector4).set(p.at, p.s, CROWD_DUR[k].hold, CROWD_DUR[k].decay)
    }
    set('uCheer', 'cheer')
    set('uGasp', 'gasp')
    set('uMurmur', 'murmur')
    set('uApplause', 'applause')
    set('uWave', 'wave')
    set('uOvation', 'ovation')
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

export function Dome({ led }: { led?: LedDraw } = {}) {
  return (
    <>
      <Ambient />
      <Bowl />
      <Crowd />
      <CrowdDirector />
      <Truss />
      {MOVERS.map((m, i) => (
        <Mover key={i} {...m} />
      ))}
      <LedWalls draw={led} />
    </>
  )
}
