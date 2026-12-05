import * as THREE from 'three'
import { dressJersey } from './jersey'

/**
 * Load-time material pass for the cast. The GLBs carry plain glTF materials (MakeHuman's
 * "game engine" export); here they become broadcast-grade:
 *
 *  - Skin: physical material with a warm sheen (light scattering at the rim, the cheap cousin
 *    of subsurface scattering), softer specular, and a fine pore normal so it isn't plastic.
 *  - Eyes: glossy clearcoat cornea, so they catch the stage lights.
 *  - Hair: drawn twice. An alpha-tested opaque core writes depth, then a blended pass draws
 *    the soft strand edges over it (no more saw-tooth hairlines). Brows and lashes blend.
 *  - Fabric: sheen on the seat-coloured tops and trousers so folds read under coloured light.
 *
 * Materials are shared through the loader cache, so each one is upgraded once.
 */

let poreNormal: THREE.Texture | null = null
/** A tiling micro-normal map: soft noise bumps (pores / fine skin texture). */
function pores() {
  if (poreNormal) return poreNormal
  const N = 256
  const h = new Float32Array(N * N)
  // Value noise at two scales, tileable.
  const grid = (cells: number, amp: number) => {
    const g = Array.from({ length: cells * cells }, () => Math.random())
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const fx = (x / N) * cells
        const fy = (y / N) * cells
        const x0 = Math.floor(fx)
        const y0 = Math.floor(fy)
        const tx = fx - x0
        const ty = fy - y0
        const s = (a: number) => a * a * (3 - 2 * a)
        const v = (i: number, j: number) => g[((j % cells) * cells + (i % cells)) | 0]
        const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * s(tx)
        const b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * s(tx)
        h[y * N + x] += (a + (b - a) * s(ty)) * amp
      }
  }
  grid(64, 1)
  grid(128, 0.6)
  const data = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const at = (i: number, j: number) => h[((j + N) % N) * N + ((i + N) % N)]
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2.2
      const dy = (at(x, y + 1) - at(x, y - 1)) * 2.2
      const len = Math.hypot(dx, dy, 1)
      const i = (y * N + x) * 4
      data[i] = ((-dx / len) * 0.5 + 0.5) * 255
      data[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255
      data[i + 2] = (1 / len) * 255
      data[i + 3] = 255
    }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(26, 26)
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  poreNormal = t
  return t
}

const physical = (src: THREE.MeshStandardMaterial, extra: THREE.MeshPhysicalMaterialParameters) => {
  const m = new THREE.MeshPhysicalMaterial({
    name: src.name,
    map: src.map,
    normalMap: src.normalMap,
    normalScale: src.normalScale?.clone(),
    roughnessMap: src.roughnessMap,
    metalnessMap: src.metalnessMap,
    color: src.color.clone(),
    roughness: src.roughness,
    metalness: src.metalness,
    alphaTest: src.alphaTest,
    transparent: src.transparent,
    side: src.side,
    ...extra,
  })
  return m
}

type Kind = 'skin' | 'eyes' | 'hair' | 'brows' | 'lashes' | 'top' | 'trousers' | 'teeth' | 'shoes' | 'other'

function kindOf(name: string): Kind {
  const n = name.toLowerCase()
  if (n.endsWith('.body')) return 'skin'
  if (n.includes('high-poly') || n.includes('eye_') || n.endsWith('.eyes')) return 'eyes'
  if (n.includes('eyelash')) return 'lashes'
  if (n.includes('eyebrow')) return 'brows'
  if (n.endsWith('_top')) return 'top'
  if (n.endsWith('_trousers')) return 'trousers'
  if (n.includes('teeth')) return 'teeth'
  if (n.includes('shoes')) return 'shoes'
  if (/\.(short|long|ponytail|bob|braid|afro|hair)/.test(n)) return 'hair'
  return 'other'
}

const upgraded = new WeakMap<THREE.Material, THREE.Material>()

function upgrade(src: THREE.Material): THREE.Material {
  const hit = upgraded.get(src)
  if (hit) return hit
  const s = src as THREE.MeshStandardMaterial
  if (!s.isMeshStandardMaterial) return src
  for (const tex of [s.map, s.normalMap, s.roughnessMap]) if (tex) tex.anisotropy = 8
  let m: THREE.Material = src
  switch (kindOf(s.name)) {
    case 'skin': {
      const skin = physical(s, {
        roughness: 0.58,
        specularIntensity: 0.45,
        specularColor: new THREE.Color('#ffe9dc'),
        sheen: 0.35,
        sheenRoughness: 0.55,
        sheenColor: new THREE.Color('#c8604a'),
        clearcoat: 0.06,
        clearcoatRoughness: 0.5,
        normalMap: s.normalMap ?? pores(),
        normalScale: s.normalMap ? s.normalScale.clone() : new THREE.Vector2(0.07, 0.07),
      })
      m = skin
      break
    }
    case 'eyes':
      m = physical(s, { roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 0.8 })
      break
    case 'brows':
    case 'lashes': {
      const b = physical(s, { roughness: 0.7, transparent: true, depthWrite: false, alphaTest: 0.04, side: THREE.DoubleSide })
      m = b
      break
    }
    case 'hair':
      m = physical(s, {
        roughness: 0.5,
        sheen: 0.6,
        sheenRoughness: 0.35,
        sheenColor: new THREE.Color('#b9a08a'),
        specularIntensity: 0.6,
        alphaTest: 0.55,
        transparent: false,
        side: THREE.DoubleSide,
      })
      break
    case 'top':
      m = physical(s, { roughness: 0.78, sheen: 0.7, sheenRoughness: 0.6, sheenColor: s.color.clone().lerp(new THREE.Color('#ffffff'), 0.35), side: THREE.FrontSide })
      break
    case 'trousers':
      m = physical(s, { roughness: 0.85, sheen: 0.4, sheenRoughness: 0.7, sheenColor: new THREE.Color('#6a7080') })
      break
    case 'teeth':
      m = physical(s, { roughness: 0.3, clearcoat: 0.4, color: s.color.clone().multiplyScalar(0.8) })
      break
    default:
      break
  }
  upgraded.set(src, m)
  return m
}

/** Softer edges for hair: a blended copy of each hair mesh, drawn after the alpha-tested core. */
function addHairFringe(mesh: THREE.SkinnedMesh, core: THREE.MeshPhysicalMaterial) {
  let fringe = upgraded.get(core)
  if (!fringe) {
    fringe = core.clone()
    Object.assign(fringe, { transparent: true, depthWrite: false, alphaTest: 0.02 })
    upgraded.set(core, fringe)
  }
  const copy = new THREE.SkinnedMesh(mesh.geometry, fringe)
  copy.name = `${mesh.name}_fringe`
  copy.bind(mesh.skeleton, mesh.bindMatrix)
  copy.morphTargetInfluences = mesh.morphTargetInfluences // follow the brows' morphs
  copy.morphTargetDictionary = mesh.morphTargetDictionary
  copy.frustumCulled = false
  copy.castShadow = false
  copy.renderOrder = 2
  mesh.parent!.add(copy)
  copy.position.copy(mesh.position)
  copy.quaternion.copy(mesh.quaternion)
  copy.scale.copy(mesh.scale)
}

/** Upgrade every material under `root` (a cloned character). Call once per clone. */
export function upgradeCharacter(root: THREE.Object3D) {
  const hair: [THREE.SkinnedMesh, THREE.MeshPhysicalMaterial][] = []
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const next = mats.map(upgrade)
    mesh.material = Array.isArray(mesh.material) ? next : next[0]
    const k = kindOf(mats[0].name)
    if (k === 'brows' || k === 'lashes') {
      mesh.castShadow = false
      mesh.renderOrder = 1
    }
    if (k === 'eyes') mesh.castShadow = false
    if (k === 'top' || k === 'trousers') {
      mats.forEach((src, i) => {
        const kind = kindOf(src.name)
        if (kind === 'top' || kind === 'trousers') dressJersey(mesh as THREE.SkinnedMesh, next[i] as THREE.MeshPhysicalMaterial, kind)
      })
    }
    if (k === 'hair' && (mesh as THREE.SkinnedMesh).isSkinnedMesh) hair.push([mesh as THREE.SkinnedMesh, next[0] as THREE.MeshPhysicalMaterial])
  })
  for (const [m, core] of hair) addHairFringe(m, core)
}
