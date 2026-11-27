import { Bloom, EffectComposer, Noise, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'

/**
 * The picture pipeline every scene shares. The scene renders in high precision (half-float):
 * light above 1.0 is kept, bloom picks up the brightest light (LEDs, flashes, edge lights), then the Khronos Neutral curve
 * tone-maps it into the screen's range so highlights roll off softly instead of clipping and
 * saturated stage colours keep their hue. (The composer turns the renderer's own tone mapping
 * off, so it has to happen here.) Grain and vignette go on last, on the display image.
 */
export function BroadcastPost({ bloom = 1, vignette = 0.85 }: { bloom?: number; vignette?: number }) {
  return (
    <EffectComposer multisampling={0}>
      <Bloom mipmapBlur intensity={0.75 * bloom} luminanceThreshold={0.85} luminanceSmoothing={0.3} radius={0.75} />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <Vignette offset={0.22} darkness={vignette} />
      <Noise opacity={0.03} premultiply />
    </EffectComposer>
  )
}
