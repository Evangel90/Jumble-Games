import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { fx } from './fx'
import { seatPositions } from './trapdoor/Cast'
import { ME, tileCenter, useRound } from './trapdoor/round'

/** Broadcast-style camera: one framing per phase, eased, with a little hand-held drift. */
export function CameraRig() {
  const camera = useThree((s) => s.camera)
  const look = useRef(new THREE.Vector3(0, 1, 0))
  const want = useMemo(() => ({ pos: new THREE.Vector3(), at: new THREE.Vector3() }), [])

  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const t = clock.elapsedTime
    const st = useRound.getState()
    const me = seatPositions[ME]
    let rate = 1.4

    switch (st.phase) {
      case 'loading':
      case 'intro': {
        // Slow crane around the dome.
        // While loading, hold a slow idle orbit; the intro crane starts when you enter.
        const k = st.phase === 'loading' ? 0 : Math.min(fx.t, 9)
        const a = -0.9 + k * 0.16 + (st.phase === 'loading' ? t * 0.02 : 0)
        want.pos.set(Math.sin(a) * 19, 8.5 - k * 0.35, Math.cos(a) * 19)
        want.at.set(0, 2.2, 0)
        rate = st.phase === 'loading' ? 50 : 0.9
        break
      }
      case 'choosing':
        want.pos.set(Math.sin(t * 0.07) * 1.2, 11.5, 14.5)
        want.at.set(0, 0, 0.6)
        break
      case 'stepping':
      case 'blackout':
        if (!st.inRound[ME]) {
          // You're out: watch the remaining players wait in the dark.
          want.pos.set(Math.sin(t * 0.05) * 2, 7.5, 11.5)
          want.at.set(0, 0.4, 0)
          rate = 0.8
          break
        }
        if (st.phase === 'blackout') {
          // Slow push-in on your own Jumbler: the only thing you know.
          const k = Math.min(1, fx.t / 18)
          want.pos.set(me.x + 0.6 * Math.sin(t * 0.2), 2.4 + 3.6 * (1 - k), me.z + 3.2 + 4.5 * (1 - k))
          want.at.set(me.x, 1.25, me.z)
          rate = 0.8
          break
        }
        want.pos.set(me.x * 0.5, 7.5, me.z + 9)
        want.at.set(me.x * 0.6, 0.8, me.z - 1)
        break
      case 'reveal': {
        const seat = st.revealed > 0 ? st.revealOrder[st.revealed - 1] : -1
        const since = performance.now() / 1000 - st.revealedAt
        const fell = seat >= 0 && !st.survived[seat] && !st.hold // held fallers don't drop yet
        // A faller: hold above their open trapdoor and look down the well as they drop.
        // Yours we stay on; others get ~2 s before we pull back wide.
        if (fell && (seat === ME || since < 2.1)) {
          const [tx, , tz] = tileCenter(st.picks[seat])
          const body = seatPositions[seat]
          want.pos.set(tx + 0.35, 4.4, tz + 1.5)
          want.at.set(tx, Math.max(body.y, -12) - 0.5, tz - 0.15)
          rate = 5
        } else if (seat === ME) {
          want.pos.set(me.x + 0.4, 1.9, me.z + 3)
          want.at.set(me.x, 1.35, me.z)
          rate = 2.2
        } else if (st.revealed === 0) {
          // The walk-out: everyone marching onto the floor.
          want.pos.set(0, 6.8, 13)
          want.at.set(0, 0.6, -0.5)
          rate = 1.6
        } else {
          want.pos.set(0, 9.5, 12.5)
          want.at.set(0, -0.5, -0.5)
          rate = 2.5
        }
        break
      }
      case 'rescue':
        // Wide on the floor: the held players on their red trapdoors, the wheel on screen.
        want.pos.set(0.8, 8, 11.5)
        want.at.set(0, 0, -0.3)
        rate = 1.4
        break
      case 'results': {
        const a = fx.t * 0.05
        want.pos.set(Math.sin(a) * 6, 6.5, 12.5)
        want.at.set(0, 1, -0.5)
        rate = 0.7
        break
      }
    }

    const k = 1 - Math.exp(-dt * rate)
    camera.position.lerp(want.pos, k)
    look.current.lerp(want.at, k)
    // Hand-held drift, stronger when it's tense.
    const shake = 0.015 + 0.03 * (1 - fx.light)
    camera.position.x += Math.sin(t * 1.3) * shake
    camera.position.y += Math.sin(t * 1.7 + 1) * shake
    camera.lookAt(look.current)
  })
  return null
}
