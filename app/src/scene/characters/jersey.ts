import * as THREE from 'three'
import { SEATS, drawGlyph } from '../jumbler/seats'

/**
 * Makes the cast's uniform read as cloth. The MakeHuman garments export as perfectly smooth
 * shells with a blank normal map, so a torso looks like a balloon. This pass adds, in the
 * shader:
 *  - drape folds and a knit weave (a procedural bump, strongest below the chest and at the sides);
 *  - a printed crest on the chest and a large one with the contestant's name across the back.
 *
 * Everything is placed in the rest pose, in a frame centred on the upper-spine joint (metres; +Y
 * up, +Z out of the chest, +X the wearer's left), so it sticks to the cloth as they move.
 */
const IDS = ['dami', 'rosa', 'kenji', 'aisha', 'bjorn', 'priya', 'marcus', 'lena']

const prints = new Map<string, THREE.Texture>()
/** One sheet per contestant: left half = chest crest, right half = back (crest + name). White ink, alpha = coverage. */
function printSheet(id: string) {
  const hit = prints.get(id)
  if (hit) return hit
  const seat = Math.max(0, IDS.indexOf(id))
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 512
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.strokeStyle = '#fff'
  // Chest: a small crest.
  ctx.save()
  ctx.translate(256 - 220, 256 - 220)
  drawGlyph(ctx, SEATS[seat].glyph, 440)
  ctx.fill()
  ctx.restore()
  // Back: the name over a big crest outline.
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '700 104px "Barlow Condensed", "Arial Narrow", sans-serif'
  ctx.fillText(id.toUpperCase(), 768, 92)
  ctx.save()
  ctx.translate(768 - 150, 310 - 150)
  drawGlyph(ctx, SEATS[seat].glyph, 300)
  ctx.lineWidth = 22
  ctx.stroke()
  ctx.restore()
  const tex = new THREE.CanvasTexture(canvas)
  tex.anisotropy = 8
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  prints.set(id, tex)
  return tex
}

const _scale = new THREE.Vector3()
const _origin = new THREE.Vector3()
const _col = new THREE.Vector3()

/**
 * Rest-pose mesh space → a frame centred on the upper-spine joint, in metres, with the body's
 * own axes (+Y up, +Z out of the chest, +X the wearer's left). Only the joint's position is
 * taken from the bone: MakeHuman's bone rolls don't line up with the body. Null if the rig has
 * no such bone.
 */
function chestFrame(mesh: THREE.SkinnedMesh) {
  const bones = mesh.skeleton.bones
  const i = bones.findIndex((b) => /mixamorig:?Spine2$/.test(b.name))
  if (i < 0) return null
  // The bone's rest matrix in bind space: where the joint is, and how big a bone-space unit is there.
  const rest = mesh.skeleton.boneInverses[i].clone().invert()
  _origin.setFromMatrixPosition(rest)
  const unit = _col.setFromMatrixColumn(rest, 0).length() || 1
  bones[i].updateWorldMatrix(true, false)
  bones[i].getWorldScale(_scale)
  const metres = _scale.x / unit
  return new THREE.Matrix4()
    .makeScale(metres, metres, metres)
    .multiply(new THREE.Matrix4().makeTranslation(-_origin.x, -_origin.y, -_origin.z))
    .multiply(mesh.bindMatrix)
}

/** Add cloth detail (and, on tops, the prints) to a uniform material. Safe to call again for the same material. */
export function dressJersey(mesh: THREE.SkinnedMesh, mat: THREE.MeshPhysicalMaterial, kind: 'top' | 'trousers') {
  if (mat.userData.jersey || !mesh.isSkinnedMesh) return
  const frame = chestFrame(mesh)
  if (!frame) return
  mat.userData.jersey = true
  const id = mat.name.split('_')[0]
  const top = kind === 'top'
  // Dark ink on a pale shirt, white on the rest.
  const hsl = { h: 0, s: 0, l: 0 }
  mat.color.getHSL(hsl)
  const ink = hsl.l > 0.6 ? new THREE.Color('#141821') : new THREE.Color('#ffffff')
  const uniforms = {
    uChest: { value: frame },
    uPrint: { value: top ? printSheet(id) : null },
    uInk: { value: ink },
    uFold: { value: top ? 1 : 0.8 },
    // Paint that has hit them (Game 3): how many stains, and whose colour.
    uPaint: { value: new THREE.Color('#ffffff') },
    uStains: { value: 0 },
  }
  if (top) mat.userData.paint = { color: uniforms.uPaint.value, stains: uniforms.uStains }
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uChest;\nvarying vec3 vChest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvChest = (uChest * vec4(position, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vChest;
uniform sampler2D uPrint;
uniform vec3 uInk;
uniform float uFold;
uniform vec3 uPaint;
uniform float uStains;
float gPaint = 0.0;
// A burst of paint on the cloth: a spiky body, and runs trailing down from it.
float paintBlot(vec2 p, vec2 c, float R, float seed) {
  vec2 d = p - c;
  float a = atan(d.y, d.x);
  float edge = R * (0.64 + 0.2 * sin(a * 7.0 + seed) + 0.16 * sin(a * 13.0 + seed * 2.3));
  float body = 1.0 - smoothstep(edge * 0.88, edge, length(d));
  float run = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float x = c.x + (fi - 1.0) * R * 0.42 + sin(seed + fi) * R * 0.12;
    float len = R * (1.1 + 1.1 * fract(sin(seed * 3.1 + fi * 7.7) * 43.0));
    float w = R * 0.085;
    run = max(run, (1.0 - smoothstep(w * 0.6, w, abs(p.x - x))) * step(c.y - len, p.y) * step(p.y, c.y));
  }
  return max(body, run);
}
float clothHeight(vec3 c) {
  // Drape: long folds that run mostly down the body, pulled sideways towards the waist.
  float low = 0.45 + 0.55 * (1.0 - smoothstep(-0.28, 0.05, c.y));
  float side = 0.55 + 0.45 * smoothstep(0.06, 0.2, abs(c.x));
  float a = sin(c.x * 26.0 + c.y * 5.0 + 2.6 * sin(c.y * 8.0 + c.z * 5.0));
  float b = sin(c.y * 17.0 - c.x * 9.0 + 2.1 * sin(c.x * 11.0 - c.z * 6.0));
  float folds = (a * 0.6 + b * 0.4) * 0.02 * low * side;
  // Knit: fades out before it gets smaller than a pixel.
  float fine = 1.0 - smoothstep(0.15, 0.5, fwidth(c.x) * 900.0);
  float weave = sin(c.x * 2200.0) * sin(c.y * 2200.0) * 0.00012 * fine;
  return (folds + weave) * uFold;
}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
// Folds hold shadow in their valleys, whatever the light is doing.
diffuseColor.rgb *= clamp(1.0 + 11.0 * clothHeight(vChest), 0.62, 1.16);
${
  top
    ? `{
  // Chest crest, high on the breastbone where the cloth lies flattest, and the back print.
  vec2 f = vec2(0.5 + vChest.x / 0.12, 0.5 + (vChest.y - 0.08) / 0.12);
  vec2 k = vec2(0.5 - vChest.x / 0.36, 0.5 + (vChest.y + 0.03) / 0.36);
  float onF = step(0.0, vChest.z) * step(abs(f.x - 0.5), 0.5) * step(abs(f.y - 0.5), 0.5);
  float onB = step(vChest.z, 0.0) * step(abs(k.x - 0.5), 0.5) * step(abs(k.y - 0.5), 0.5) * step(abs(vChest.x), 0.19);
  float inkA = onF * texture2D(uPrint, vec2(f.x * 0.5, f.y)).a + onB * texture2D(uPrint, vec2(0.5 + k.x * 0.5, k.y)).a;
  diffuseColor.rgb = mix(diffuseColor.rgb, uInk, clamp(inkA, 0.0, 1.0) * 0.92);
  // Paint from the duel: on the torso, front and back (it soaks through), over the print.
  if (uStains > 0.5) {
    float m = paintBlot(vChest.xy, vec2(0.04, 0.07), 0.125, 1.0);
    if (uStains > 1.5) m = max(m, paintBlot(vChest.xy, vec2(-0.08, -0.06), 0.105, 4.0));
    if (uStains > 2.5) m = max(m, paintBlot(vChest.xy, vec2(0.07, -0.18), 0.1, 7.0));
    if (uStains > 3.5) m = max(m, paintBlot(vChest.xy, vec2(-0.02, 0.16), 0.085, 9.0));
    gPaint = m * step(abs(vChest.x), 0.21);
    diffuseColor.rgb = mix(diffuseColor.rgb, uPaint, gPaint * 0.96);
  }
}`
    : ''
}`,
      )
      // Wet paint catches the light a little, so a hit still reads when the set goes dark.
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uPaint * gPaint * 0.35;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  // Bump from the cloth height field (same construction as three's bumpMap, without a texture).
  float h = clothHeight(vChest);
  vec2 dH = vec2(dFdx(h), dFdy(h));
  vec3 sx = dFdx(-vViewPosition);
  vec3 sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal);
  vec3 r2 = cross(normal, sx);
  float det = dot(sx, r1) * faceDirection;
  vec3 grad = sign(det) * (dH.x * r1 + dH.y * r2);
  normal = normalize(abs(det) * normal - grad);
}`,
      )
  }
  mat.customProgramCacheKey = () => `jersey-${kind}`
  mat.needsUpdate = true
}
