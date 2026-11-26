import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type { ThreeElements } from '@react-three/fiber'
import { createJumbler } from './rig'
import type { BodyState } from './poses'

type GroupProps = Omit<ThreeElements['group'], 'ref'>

export interface JumblerProps extends GroupProps {
  seat: number
  state: BodyState
  seed?: number
}

/** A single contestant. The rig is rebuilt only when the seat changes. */
export function Jumbler({ seat, state, seed, ...group }: JumblerProps) {
  const rig = useMemo(() => createJumbler(seat, seed), [seat, seed])
  useEffect(() => () => rig.dispose(), [rig])

  const stateRef = useRef(state)
  stateRef.current = state

  useFrame((_, dt) => rig.update(stateRef.current, dt))

  return (
    <group {...group}>
      <primitive object={rig.root} />
    </group>
  )
}
