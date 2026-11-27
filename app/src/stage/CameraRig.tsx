import { LENS, dolly, useBroadcastCamera } from './broadcast'
import { fx } from './fx'
import { seatPositions } from './trapdoor/Cast'
import { ME, tileCenter, useRound } from './trapdoor/round'
import { crowdShot, hostShot, hostTalking, lineShot } from './shots'
import * as THREE from 'three'

/** Where the host stands in Game 1 (TrapdoorStage places him there). */
export const HOST_AT: [number, number, number] = [-7.4, 0, 3.4]
export const HOST_YAW = 0.75
export const HOST_STAND = 1.2
const tmpFrom = new THREE.Vector3()
const tmpTo = new THREE.Vector3()

export { LENS }

/**
 * Game 1 on the shared broadcast rig. Shot vocabulary: WIDE (the floor from the front, high),
 * BEHIND YOU, PUSH-IN (on you in the blackout), TRAPDOOR (above an open trapdoor, cut to),
 * RESCUE (the floor and the wheel).
 */
export function CameraRig() {
  useBroadcastCamera((shot, t) => {
    const st = useRound.getState()
    const me = seatPositions[ME]
    const wide = (key = 'wide') => {
      shot.key = key
      shot.pos.set(0, 11.5, 14.5)
      shot.at.set(0, 0, 0.6)
    }
    switch (st.phase) {
      case 'loading':
        shot.key = 'loading'
        shot.pos.set(Math.sin(-0.9 + t * 0.02) * 19, 8.5, Math.cos(-0.9 + t * 0.02) * 19)
        shot.at.set(0, 2.2, 0)
        shot.smooth = 0.2
        break
      case 'intro': {
        // Establishing crane → the host's welcome to camera (while Max talks) → the crane
        // finishes → a slow track along the players.
        if (fx.t > 1.6 && fx.t < 10 && hostTalking()) hostShot(shot, HOST_AT, HOST_YAW, HOST_STAND)
        else if (fx.t < 11) {
          const e = dolly(fx.t, 11)
          const a = -0.9 + 1.4 * e
          shot.key = 'intro'
          shot.pos.set(Math.sin(a) * 19, 8.5 - 3 * e, Math.cos(a) * 19)
          shot.at.set(0, 2.2 - 1.2 * e, 0)
          shot.smooth = 0.6
          shot.cut = fx.t > 1.6 // back from the host: a cut, not a swing
        } else {
          // Meet the players: a slow track along the ledge.
          const xs = seatPositions.map((p) => p.x)
          const z = seatPositions.reduce((m, p) => m + p.z, 0) / seatPositions.length
          lineShot(shot, tmpFrom.set(Math.min(...xs), 0, z), tmpTo.set(Math.max(...xs), 0, z), dolly(fx.t - 11, 6), 3.6)
        }
        break
      }
      case 'choosing':
        wide()
        break
      case 'stepping':
      case 'blackout':
        if (!st.inRound[ME]) {
          // You're out: the floor, wide, while the others wait in the dark.
          const e = dolly(fx.t, 14)
          shot.key = 'wide-dark'
          shot.pos.set(0, 8.5 - 1.5 * e, 12.5 - 1.5 * e)
          shot.at.set(0, 0.4, 0)
          shot.smooth = 1.2
        } else if (st.phase === 'blackout') {
          // A slow push-in on you: the only thing you know.
          const e = dolly(fx.t, 18)
          shot.key = 'push-you'
          shot.pos.set(me.x + 0.6, 2.4 + 3.6 * (1 - e), me.z + 3.2 + 4.5 * (1 - e))
          shot.at.set(me.x, 1.25, me.z)
          shot.smooth = 1.2
        } else {
          shot.key = 'behind-you'
          shot.pos.set(me.x * 0.5, 7.5, me.z + 9)
          shot.at.set(me.x * 0.6, 0.8, me.z - 1)
        }
        break
      case 'reveal': {
        const seat = st.revealed > 0 ? st.revealOrder[st.revealed - 1] : -1
        const since = performance.now() / 1000 - st.revealedAt
        const fell = seat >= 0 && !st.survived[seat] && !st.hold // held fallers don't drop yet
        if (fell && (seat === ME || since < 2.4)) {
          // Cut to above the open trapdoor and look down the well as they drop.
          const [tx, , tz] = tileCenter(st.picks[seat])
          const body = seatPositions[seat]
          shot.key = `trapdoor-${seat}-${st.round}`
          shot.cut = true
          shot.pos.set(tx + 0.35, 4.4, tz + 1.5)
          shot.at.set(tx, Math.max(body.y, -12) - 0.5, tz - 0.15)
          shot.smooth = 0.35
        } else if (seat === ME) {
          shot.key = `you-${st.round}`
          shot.cut = true
          shot.pos.set(me.x + 0.4, 1.9, me.z + 3)
          shot.at.set(me.x, 1.35, me.z)
        } else if (st.revealed === 0) {
          // The walk-out: everyone marching onto the floor.
          shot.key = 'walkout'
          shot.pos.set(0, 6.8, 13)
          shot.at.set(0, 0.6, -0.5)
        } else {
          shot.key = 'floor'
          shot.pos.set(0, 9.5, 12.5)
          shot.at.set(0, -0.5, -0.5)
        }
        break
      }
      case 'rescue':
        shot.key = 'rescue'
        shot.pos.set(0.8, 8, 11.5)
        shot.at.set(0, 0, -0.3)
        break
      case 'results': {
        if (fx.t < 2.8) {
          // The crowd's reaction first.
          crowdShot(shot, Math.PI * 0.82, t)
          break
        }
        shot.cut = true // straight back from the stands, no swing across the bowl
        const a = 0.5 * dolly(fx.t - 2.8, 12)
        shot.key = 'results'
        shot.pos.set(Math.sin(a) * 6, 6.5, 12.5)
        shot.at.set(0, 1, -0.5)
        shot.smooth = 1.4
        break
      }
    }
  })
  return null
}
