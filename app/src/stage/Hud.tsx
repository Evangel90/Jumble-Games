import { useEffect, useState } from 'react'
import { useProgress } from '@react-three/drei'
import { CAST, ESCALATE_ROUND, ME, TILE_COUNT, useRound } from './trapdoor/round'
import { Wheel } from './Wheel'
import { SeatGlyph } from './SeatGlyph'
import { setVoice, useCaption } from '../audio/commentary'
import { score } from '../audio/score'

function useTicker(active: boolean) {
  const [, setN] = useState(0)
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setN((n) => n + 1), 250)
    return () => clearInterval(id)
  }, [active])
}

function ChainTicker() {
  const chain = useRound((s) => s.chain)
  if (!chain.length) return null
  return (
    <aside className="chain">
      <div className="chain-title">
        Chain <span className="sim">simulated</span>
      </div>
      {chain.map((s, i) => (
        <div key={i} className={`chain-step ${s.state}`}>
          <span className="dot" />
          <span className="label">{s.label}</span>
          {s.detail && <span className="detail">{s.detail}</span>}
        </div>
      ))}
    </aside>
  )
}

function Roster() {
  const { phase, sealed, committed, survived, revealOrder, revealed, inRound, advancing, rescued, hold, spun, dropped } =
    useRound()
  const shown = new Set(phase === 'reveal' || phase === 'rescue' || phase === 'results' ? revealOrder.slice(0, revealed) : [])
  const status = (seat: number): [string, string] => {
    if (advancing) return advancing.includes(seat) ? ['safe', rescued.includes(seat) ? 'wheel' : 'through'] : ['out', 'out']
    if (!inRound[seat]) return ['out', 'out']
    if (!shown.has(seat)) {
      if (seat !== ME) return committed[seat] ? ['sealed', 'picked'] : ['thinking', '…']
      return phase === 'choosing' ? (sealed[seat] ? ['thinking', 'picked'] : ['thinking', '…']) : ['sealed', 'locked in']
    }
    if (survived[seat]) return ['safe', 'safe']
    if (hold) {
      const w = rescued.indexOf(seat)
      if (w >= 0 && w < spun) return ['safe', 'saved']
      if (!dropped) return ['held', 'held']
    }
    return ['out', 'fell']
  }
  return (
    <div className="roster">
      {CAST.map((c) => {
        const [cls, label] = status(c.seat)
        return (
          <div key={c.id} className={`seat ${cls} ${c.seat === ME ? 'me' : ''}`} style={{ ['--seat' as string]: c.color }}>
            <SeatGlyph glyph={c.glyph} color={c.color} size={18} />
            <span className="seat-name">{c.seat === ME ? 'You' : c.name}</span>
            <span className="seat-status">{label}</span>
          </div>
        )
      })}
    </div>
  )
}

function LowerThird() {
  const { phase, revealOrder, revealed, survived, hold } = useRound()
  if (phase !== 'reveal' || revealed === 0) return null
  const seat = revealOrder[revealed - 1]
  const c = CAST[seat]
  const ok = survived[seat]
  return (
    <div key={revealed} className="lower-third pop" style={{ ['--seat' as string]: c.color }}>
      <div className="lt-seat">
        <SeatGlyph glyph={c.glyph} color={c.color} size={14} /> {c.name.toUpperCase()}
        {seat === ME ? ' · YOU' : ''}
      </div>
      <div className={`lt-state ${ok ? 'ok' : hold ? 'held' : 'bad'}`}>
        {ok ? 'Survives' : hold ? 'On a trapdoor' : 'Falls'}
      </div>
    </div>
  )
}

function CaptionBar() {
  const caption = useCaption((s) => s.caption)
  if (!caption) return null
  return (
    <div key={caption.id} className={`caption ${caption.who}`}>
      <span className="caption-who">{caption.speaker}</span>
      <span className="caption-text">{caption.text}</span>
    </div>
  )
}

function SoundToggle() {
  const [muted, setMuted] = useState(score.isMuted)
  const voice = useCaption((s) => s.voice)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase()
      if (k === 'm') {
        score.setMuted(!score.isMuted)
        setMuted(score.isMuted)
      }
      if (k === 'v') setVoice(!useCaption.getState().voice)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <div className="toggles">
      <button className="sound" title="Commentary voice (V). Captions stay on." onClick={() => setVoice(!voice)}>
        {voice ? 'Voice on' : 'Voice off'}
      </button>
      <button
        className="sound"
        title="All sound (M)"
        onClick={() => {
          score.setMuted(!muted)
          setMuted(!muted)
        }}
      >
        {muted ? 'Sound off' : 'Sound on'}
      </button>
    </div>
  )
}

async function enter() {
  try {
    await score.start()
  } catch (e) {
    console.warn('audio failed to start', e)
  }
  useRound.getState().ready()
}

export function Hud() {
  const st = useRound()
  const { active, progress } = useProgress()
  useTicker(st.phase === 'choosing' || (st.phase === 'results' && !st.advancing))
  const playing = st.inRound[ME]
  const left = Math.max(0, Math.ceil(st.phaseLength - (performance.now() / 1000 - st.phaseAt)))

  return (
    <div className="hud">
      {(st.phase === 'loading' || active) && (
        <div className="loader">
          <div className="brand-mark">JUMBLE GAMES</div>
          <div className="bar">
            <span style={{ width: `${progress}%` }} />
          </div>
          {st.loaded && !active ? (
            <button className="cta enter" onClick={enter}>
              Enter the Dome
            </button>
          ) : (
            <div className="brand-sub">Building the Dome · {Math.round(progress)}%</div>
          )}
          <div className="brand-sub dim">Sound on · headphones recommended</div>
        </div>
      )}

      <header className="brand">
        <div className="brand-mark small">JUMBLE GAMES</div>
        <div className="brand-sub">Round {st.round} · Trapdoor Floor</div>
      </header>

      {st.phase !== 'loading' && st.phase !== 'intro' && <Roster />}
      <ChainTicker />
      {st.phase !== 'loading' && <SoundToggle />}
      <LowerThird />
      <Wheel />

      <div className="bottom-stack">
        <CaptionBar />
        <div className="dock">
          {st.phase === 'intro' && (
            <button className="cta ghost" onClick={st.skipIntro}>
              Skip intro
            </button>
          )}
          {st.phase === 'choosing' &&
            (playing ? (
              <>
                <div className="prompt">
                  {st.bumpedBy !== null && st.myPick === null ? (
                    <>
                      <b>{CAST[st.bumpedBy].name} took your tile.</b> Pick another one.
                    </>
                  ) : (
                    <>
                      <b>Pick a tile.</b>{' '}
                      {st.round === 1
                        ? 'Some are trapdoors. Everyone sees where everyone stands; only the floor is secret.'
                        : `${st.round >= ESCALATE_ROUND ? 'Trapdoors now come in twice as fast.' : 'Fresh trapdoors went in this round, even under tiles that held.'} ${TILE_COUNT - st.holes.size} tiles still in play.`}
                    </>
                  )}
                  <span className="timer">{left}s</span>
                </div>
                <button className="cta" disabled={st.myPick === null || !st.botsDone} onClick={st.lockIn}>
                  {!st.botsDone ? 'Bots picking…' : st.myPick === null ? 'Click a tile' : 'Lock in'}
                </button>
              </>
            ) : (
              <div className="prompt">
                <b>You're out of Game 1.</b> Watching round {st.round}: the others are picking.
                <span className="timer">{left}s</span>
              </div>
            ))}
          {(st.phase === 'stepping' || st.phase === 'blackout') && (
            <div className="prompt dark">
              {playing
                ? 'You\'re locked in. The lights are out while the chain checks the encrypted floor: nobody can see it.'
                : 'Everyone is locked in. The chain is checking the encrypted floor.'}
            </div>
          )}
          {st.phase === 'results' &&
            (st.advancing ? (
              <>
                <div className={`verdict ${st.advancing.includes(ME) ? 'ok' : 'bad'}`}>
                  {st.advancing.includes(ME)
                    ? st.rescued.includes(ME)
                      ? 'The wheel saved you: through to Game 2'
                      : 'You go through to Game 2'
                    : 'Your tournament ends here'}
                </div>
                <button className="cta" onClick={st.replay}>
                  Play Game 1 again
                </button>
              </>
            ) : (
              <>
                <div className={`verdict ${st.alive[ME] ? 'ok' : 'bad'}`}>
                  {st.alive[ME]
                    ? `You survived round ${st.round}`
                    : st.inRound[ME]
                      ? 'You fell through'
                      : `${st.alive.filter(Boolean).length} still standing`}
                </div>
                <button className="cta ghost" onClick={st.nextRound}>
                  Round {st.round + 1} in {left}s
                </button>
              </>
            ))}
        </div>
      </div>
    </div>
  )
}
