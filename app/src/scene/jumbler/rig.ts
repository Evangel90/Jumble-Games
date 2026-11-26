import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { BONE_KEYS, HIPS_HEIGHT, buildSkeleton } from './skeleton'
import type { BoneKey, Bones } from './skeleton'
import { FaceScreen } from './face'
import { FACE_FOR_STATE, pose } from './poses'
import type { BodyState } from './poses'
import { SEATS, drawGlyph } from './seats'

/* ---------- shared geometry (one copy for all Jumblers) ---------- */

const geoCache = new Map<string, THREE.BufferGeometry>()
function cached<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  let g = geoCache.get(key)
  if (!g) {
    g = make()
    geoCache.set(key, g)
  }
  return g as T
}
const rbox = (w: number, h: number, d: number, r = 0.03, seg = 3) =>
  cached(`rb${w}|${h}|${d}|${r}|${seg}`, () => new RoundedBoxGeometry(w, h, d, seg, r))
const capsule = (r: number, len: number) =>
  cached(`cap${r}|${len}`, () => new THREE.CapsuleGeometry(r, len, 6, 14))
const torus = (r: number, tube: number) =>
  cached(`tor${r}|${tube}`, () => new THREE.TorusGeometry(r, tube, 8, 24))
const cyl = (r: number, h: number) => cached(`cyl${r}|${h}`, () => new THREE.CylinderGeometry(r, r, h, 16))
const sphere = (r: number) => cached(`sph${r}`, () => new THREE.SphereGeometry(r, 18, 12))
const plane = (w: number, h: number) => cached(`pl${w}|${h}`, () => new THREE.PlaneGeometry(w, h))

/* ---------- materials (per Jumbler, so seat colour and glow can animate) ---------- */

function makeMaterials(seatColor: string, glyphTexture: THREE.Texture, faceTexture: THREE.Texture) {
  const seat = new THREE.Color(seatColor)
  const suit = new THREE.MeshPhysicalMaterial({
    color: seat,
    roughness: 0.38,
    metalness: 0.05,
    clearcoat: 0.75,
    clearcoatRoughness: 0.22,
  })
  const graphite = new THREE.MeshStandardMaterial({ color: '#2a2d35', roughness: 0.55, metalness: 0.3 })
  const glove = new THREE.MeshPhysicalMaterial({
    color: '#eceef2',
    roughness: 0.42,
    clearcoat: 0.5,
    clearcoatRoughness: 0.3,
  })
  const glow = new THREE.MeshStandardMaterial({
    color: seat,
    emissive: seat,
    emissiveIntensity: 2.4,
    toneMapped: false,
  })
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#0a0c11',
    roughness: 0.12,
    metalness: 0.2,
    clearcoat: 1,
  })
  const glyph = new THREE.MeshBasicMaterial({
    map: glyphTexture,
    transparent: true,
    toneMapped: false,
  })
  glyph.color.setScalar(2.2)
  const face = new THREE.MeshBasicMaterial({ map: faceTexture, toneMapped: false })
  face.color.setScalar(1.9)
  return { suit, graphite, glove, glow, glass, glyph, face }
}

type Mats = ReturnType<typeof makeMaterials>

function makeGlyphTexture(seatIndex: number) {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = SEATS[seatIndex].color
  ctx.shadowColor = SEATS[seatIndex].color
  ctx.shadowBlur = 10
  drawGlyph(ctx, SEATS[seatIndex].glyph, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/* ---------- body parts, attached rigidly to bones ---------- */

function part(
  bone: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  pos: [number, number, number],
  rot: [number, number, number] = [0, 0, 0],
) {
  const m = new THREE.Mesh(geo, mat)
  m.position.set(...pos)
  m.rotation.set(...rot)
  m.castShadow = true
  m.receiveShadow = true
  bone.add(m)
  return m
}

function buildBody(b: Bones, m: Mats) {
  const H = Math.PI / 2

  // Pelvis, belt and core.
  part(b.Hips, rbox(0.3, 0.15, 0.2, 0.05), m.graphite, [0, -0.01, 0])
  part(b.Hips, rbox(0.32, 0.04, 0.22, 0.018), m.glow, [0, 0.06, 0])
  part(b.Spine, rbox(0.25, 0.15, 0.17, 0.05), m.graphite, [0, 0.06, 0])
  part(b.Spine1, rbox(0.31, 0.17, 0.2, 0.06), m.suit, [0, 0.06, 0])

  // Chest with glyph plate, and the back light-pack (the Game 2 lantern).
  part(b.Spine2, rbox(0.42, 0.26, 0.25, 0.08), m.suit, [0, 0.08, 0])
  part(b.Spine2, rbox(0.17, 0.15, 0.03, 0.012), m.glass, [0, 0.1, 0.12])
  part(b.Spine2, plane(0.11, 0.11), m.glyph, [0, 0.1, 0.137])
  part(b.Spine2, rbox(0.24, 0.22, 0.1, 0.035), m.graphite, [0, 0.08, -0.16])
  part(b.Spine2, rbox(0.16, 0.03, 0.012, 0.005), m.glow, [0, 0.13, -0.212])
  part(b.Spine2, rbox(0.16, 0.03, 0.012, 0.005), m.glow, [0, 0.07, -0.212])

  // Neck and TV head.
  part(b.Neck, cyl(0.045, 0.09), m.graphite, [0, 0.03, 0])
  part(b.Head, rbox(0.42, 0.32, 0.3, 0.07, 4), m.suit, [0, 0.17, 0])
  part(b.Head, rbox(0.37, 0.26, 0.02, 0.02), m.graphite, [0, 0.17, 0.142])
  part(b.Head, plane(0.33, 0.22), m.face, [0, 0.17, 0.1535])
  part(b.Head, cyl(0.032, 0.035), m.graphite, [0.222, 0.17, 0], [0, 0, H])
  part(b.Head, cyl(0.032, 0.035), m.graphite, [-0.222, 0.17, 0], [0, 0, H])
  part(b.Head, cyl(0.008, 0.13), m.graphite, [0.1, 0.38, -0.02], [0, 0, -0.32])
  const antennaTip = part(b.Head, sphere(0.026), m.glow, [0.121, 0.443, -0.02])

  // Arms (mirrored). Capsules are built along Y, so rotate them to lie along ±X.
  for (const side of [1, -1] as const) {
    const sh = side === 1 ? b.LeftArm : b.RightArm
    const fa = side === 1 ? b.LeftForeArm : b.RightForeArm
    const hand = side === 1 ? b.LeftHand : b.RightHand
    part(sh, rbox(0.16, 0.14, 0.18, 0.06), m.suit, [0.02 * side, 0.015, 0])
    part(sh, capsule(0.056, 0.13), m.suit, [0.14 * side, 0, 0], [0, 0, H])
    part(fa, torus(0.05, 0.016), m.graphite, [0, 0, 0], [0, H, 0])
    part(fa, capsule(0.049, 0.13), m.graphite, [0.12 * side, 0, 0], [0, 0, H])
    part(fa, torus(0.048, 0.012), m.glow, [0.2 * side, 0, 0], [0, H, 0])
    part(hand, rbox(0.1, 0.055, 0.095, 0.025), m.glove, [0.055 * side, 0, 0])
    part(hand, rbox(0.045, 0.035, 0.035, 0.014), m.glove, [0.03 * side, 0.005, 0.058])
  }

  // Legs (mirrored).
  for (const side of [1, -1] as const) {
    const up = side === 1 ? b.LeftUpLeg : b.RightUpLeg
    const leg = side === 1 ? b.LeftLeg : b.RightLeg
    const foot = side === 1 ? b.LeftFoot : b.RightFoot
    part(up, sphere(0.072), m.graphite, [0, 0, 0])
    part(up, capsule(0.078, 0.24), m.suit, [0, -0.21, 0])
    part(leg, torus(0.07, 0.018), m.graphite, [0, 0, 0], [H, 0, 0])
    part(leg, capsule(0.064, 0.25), m.graphite, [0, -0.2, 0])
    part(leg, rbox(0.11, 0.22, 0.045, 0.02), m.suit, [0, -0.19, 0.058])
    part(foot, rbox(0.15, 0.11, 0.27, 0.045), m.graphite, [0, -0.03, 0.05])
    part(foot, rbox(0.155, 0.026, 0.275, 0.012), m.glow, [0, -0.083, 0.05])
  }

  return { antennaTip }
}

/* ---------- the rig ---------- */

export interface JumblerRig {
  root: THREE.Group
  bones: Bones
  skeleton: THREE.Skeleton
  face: FaceScreen
  /** Advance the rig. `state` picks the body pose and default face expression. */
  update(state: BodyState, dt: number): void
  dispose(): void
}

export function createJumbler(seatIndex: number, seed = Math.random() * 100): JumblerRig {
  const { root: hips, bones, skeleton } = buildSkeleton()
  const face = new FaceScreen(SEATS[seatIndex].color, seed)
  const glyphTex = makeGlyphTexture(seatIndex)
  const mats = makeMaterials(SEATS[seatIndex].color, glyphTex, face.texture)
  const { antennaTip } = buildBody(bones, mats)

  const root = new THREE.Group()
  root.name = `jumbler-${SEATS[seatIndex].name}`
  root.add(hips)

  let time = 0
  let first = true

  return {
    root,
    bones,
    skeleton,
    face,
    update(state, dt) {
      const step = Math.min(dt, 0.05)
      time += step
      const target = pose(state, time + seed)
      // Blend factor toward the target pose. The first frame snaps (alpha = 1) so a
      // new Jumbler never flashes its T-pose, even when that frame's dt is 0.
      const alpha = first ? 1 : 1 - Math.exp(-target.stiffness * step)
      first = false
      for (const key of BONE_KEYS) {
        const bone = bones[key as BoneKey]
        const r = target.rot[key as BoneKey]
        bone.rotation.x += ((r ? r[0] : 0) - bone.rotation.x) * alpha
        bone.rotation.y += ((r ? r[1] : 0) - bone.rotation.y) * alpha
        bone.rotation.z += ((r ? r[2] : 0) - bone.rotation.z) * alpha
      }
      bones.Hips.position.y += (HIPS_HEIGHT + target.hipsY - bones.Hips.position.y) * alpha

      face.set(FACE_FOR_STATE[state], time)
      face.draw(time)

      // Antenna light: slow heartbeat, faster when tense, solid gold for the winner.
      const rate = state === 'nervous' || state === 'locked' ? 6 : state === 'falling' ? 14 : 1.6
      const blink = 0.5 + 0.5 * Math.sin(time * rate)
      antennaTip.scale.setScalar(0.85 + 0.25 * blink)
      mats.glow.emissiveIntensity = state === 'eliminated' ? 0.25 : 1.6 + 1.4 * blink * 0.4
    },
    dispose() {
      face.dispose()
      glyphTex.dispose()
      for (const mat of Object.values(mats)) mat.dispose()
    },
  }
}
