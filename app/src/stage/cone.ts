import * as THREE from 'three'

type ConeMaterial = THREE.ShaderMaterial & { uniforms: { opacity: { value: number } } }

/** drei's volumetric <SpotLight> takes opacity as a prop; drive it per frame instead. */
export function setConeOpacity(light: THREE.SpotLight | null, value: number) {
  if (!light) return
  let mat = light.userData.cone as ConeMaterial | undefined
  if (!mat) {
    light.traverse((o) => {
      const m = (o as THREE.Mesh).material as ConeMaterial | undefined
      if (!mat && m?.uniforms?.opacity) mat = m
    })
    light.userData.cone = mat
  }
  if (mat) mat.uniforms.opacity.value = value
}
