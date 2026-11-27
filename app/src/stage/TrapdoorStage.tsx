import { Suspense, useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Environment, Lightformer, SpotLight } from '@react-three/drei'
import { Bloom, EffectComposer, Noise, Vignette } from '@react-three/postprocessing'
import * as THREE from 'three'
import { preloadCharacters } from '../scene/characters/useCharacter'
import { CameraRig, HOST_AT, HOST_STAND, HOST_YAW, LENS } from './CameraRig'
import { Dome } from './Dome'
import { FxDriver, fx } from './fx'
import { Hud } from './Hud'
import { OnAir } from './OnAir'
import { ShowRunner } from '../audio/ShowRunner'
import { score } from '../audio/score'
import { useShow } from './show'
import { Contestants, Host, seatPositions } from './trapdoor/Cast'
import { HostPodium, TrapdoorFloor } from './trapdoor/Floor'
import { CAST, COLS, HOST_ID, LEDGE_Z, ME, PITCH, ROWS, useRound } from './trapdoor/round'
import { setConeOpacity } from './cone'
import './stage.css'

preloadCharacters([...CAST.map((c) => c.id), HOST_ID])


/** Arena deck around the pit, with a rectangular hole for the shaft. */
function ArenaFloor() {
  const geo = useMemo(() => {
    const shape = new THREE.Shape()
    shape.absarc(0, 0, 17.2, 0, Math.PI * 2, false)
    const hw = (COLS * PITCH) / 2 + 0.5
    const hd = (ROWS * PITCH) / 2 + 0.5
    const hole = new THREE.Path()
    hole.moveTo(-hw, -hd)
    hole.lineTo(hw, -hd)
    hole.lineTo(hw, hd)
    hole.lineTo(-hw, hd)
    hole.closePath()
    shape.holes.push(hole)
    return new THREE.ShapeGeometry(shape, 64)
  }, [])
  return (
    <mesh geometry={geo} rotation-x={-Math.PI / 2} position-y={-0.6} receiveShadow>
      <meshStandardMaterial color="#0b0d13" metalness={0.6} roughness={0.32} />
    </mesh>
  )
}

/** The one cold light that stays on in the blackout: on you, because you know your own move. */
function YourSpotlight() {
  const light = useRef<THREE.SpotLight>(null)
  const target = useMemo(() => new THREE.Object3D(), [])
  useFrame(() => {
    const me = seatPositions[ME]
    target.position.set(me.x, me.y, me.z)
    target.updateMatrixWorld()
    if (light.current) {
      light.current.position.set(me.x + 0.5, me.y + 9, me.z + 1.5)
      light.current.intensity = 260 * fx.cold
      setConeOpacity(light.current, 0.35 * fx.cold)
    }
  })
  return (
    <>
      <primitive object={target} />
      <SpotLight
        ref={light}
        target={target}
        color="#cfe6ff"
        angle={0.13}
        penumbra={0.5}
        distance={14}
        attenuation={10}
        anglePower={6}
        opacity={0.35}
        radiusTop={0.05}
        radiusBottom={1.2}
      />
    </>
  )
}

/** Low blue wash over the ledge and floor: waiting in the dark, but still visible. */
function DarkWash() {
  const ledge = useRef<THREE.SpotLight>(null)
  const floor = useRef<THREE.SpotLight>(null)
  const targets = useMemo(() => {
    const a = new THREE.Object3D()
    a.position.set(0, 0, LEDGE_Z - 0.6)
    const b = new THREE.Object3D()
    b.position.set(0, 0, 0)
    return [a, b]
  }, [])
  useFrame(() => {
    if (ledge.current) ledge.current.intensity = 160 * fx.wash
    if (floor.current) floor.current.intensity = 140 * fx.wash
  })
  return (
    <>
      <primitive object={targets[0]} />
      <primitive object={targets[1]} />
      <spotLight ref={ledge} target={targets[0]} position={[0, 9, LEDGE_Z + 6]} angle={0.42} penumbra={0.9} color="#6f8cff" />
      <spotLight ref={floor} target={targets[1]} position={[0, 12, 4]} angle={0.55} penumbra={1} color="#5a6fd8" />
    </>
  )
}

function HostLight() {
  const light = useRef<THREE.SpotLight>(null)
  const target = useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(HOST_AT[0], 2, HOST_AT[2])
    return o
  }, [])
  useFrame(() => {
    if (light.current) light.current.intensity = 60 + 260 * fx.light
  })
  return (
    <>
      <primitive object={target} />
      <spotLight ref={light} target={target} position={[HOST_AT[0] + 3, 7, HOST_AT[2] + 5]} angle={0.3} penumbra={0.8} color="#ffe3c4" />
    </>
  )
}

function Ready() {
  const setLoaded = useRound((s) => s.setLoaded)
  useEffect(() => {
    // One frame after everything mounted; the player then clicks "Enter" (starts audio),
    // unless they came from the menus with audio already running.
    const id = requestAnimationFrame(() => {
      setLoaded()
      if (useShow.getState().carriedOver && score.started) useRound.getState().ready()
    })
    return () => cancelAnimationFrame(id)
  }, [setLoaded])
  return null
}

export function TrapdoorStage() {
  return (
    <div className="stage">
      <Canvas
        shadows={{ type: THREE.PCFShadowMap }}
        dpr={[1, 1.75]}
        camera={{ position: [0, 9, 19], fov: LENS, near: 0.1, far: 200 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}
        onPointerMissed={() => useRound.getState().setHover(null)}
      >
        <color attach="background" args={['#030408']} />
        <fogExp2 attach="fog" args={['#05060c', 0.022]} />
        <Environment resolution={256} frames={1}>
          <Lightformer form="rect" intensity={1.2} position={[0, 6, 8]} scale={[12, 3, 1]} />
          <Lightformer form="rect" intensity={1} color="#38e1ff" position={[-8, 3, 0]} rotation-y={Math.PI / 2} scale={[8, 2, 1]} />
          <Lightformer form="rect" intensity={1} color="#ff3d8b" position={[8, 3, 0]} rotation-y={-Math.PI / 2} scale={[8, 2, 1]} />
        </Environment>
        <FxDriver />
        <CameraRig />
        <Dome />
        <ArenaFloor />
        <TrapdoorFloor />
        <HostPodium position={HOST_AT} />
        <YourSpotlight />
        <HostLight />
        <DarkWash />
        <Suspense fallback={null}>
          <Contestants />
          <Host position={[HOST_AT[0], HOST_STAND, HOST_AT[2]]} yaw={HOST_YAW} />
          <Ready />
        </Suspense>
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur intensity={0.9} luminanceThreshold={0.9} luminanceSmoothing={0.2} />
          <Noise opacity={0.035} />
          <Vignette offset={0.2} darkness={0.85} />
        </EffectComposer>
      </Canvas>
      <Hud />
      <OnAir />
      <ShowRunner />
    </div>
  )
}
