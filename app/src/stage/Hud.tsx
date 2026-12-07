import { timeUpText } from './clock'
import { useEffect, useState } from 'react'
import { MenuButton } from './GameMenu'
import { useProgress } from '@react-three/drei'
import { CAST, ESCALATE_ROUND, ME, TILE_COUNT, useRound, type ChainStep } from './trapdoor/round'
import { useShow } from './show'
import { useNet } from '../chain/net'
import { Wheel } from './Wheel'
import { SeatGlyph } from './SeatGlyph'
import { setVoice, useCaption } from '../audio/commentary'
import { score } from '../audio/score'

export function useTicker(active: boolean) {
  const [, setN] = useState(0)
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setN((n) => n + 1), 250)
    return () => clearInterval(id)
  }, [active])
}

function ChainTicker() {
  const chain = useRound((s) => s.chain)
  return <ChainList chain={chain} />
}

/** "Tap" on touch screens, "Click" with a mouse. */
export const TAP = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click'

/** Seconds left, turning red for the last ten. */
export function Timer({ left }: { left: number }) {
  return (
    <span className={`timer ${left <= 10 ? 'urgent' : ''}`}>
      {left}
      <small>s</small>
    </span>
  )
}

/**
 * The chain ticker. On phones it folds into a one-line pill (the step in progress) and
 * opens on tap; on larger screens it is always open.
 */
export function ChainList({ chain }: { chain: ChainStep[] }) {
  const roomId = useNet((s) => (s.mode === 'online' ? s.roomId : null))
  const [open, setOpen] = useState(false)
  if (!chain.length) return null
  const active = chain.findIndex((s) => s.state === 'active')
  const current = active >= 0 ? active : chain.map((s) => s.state).lastIndexOf('done')
  return (
    <aside
      className={`chain ${open ? 'open' : ''} ${chain[current]?.state ?? ''}`}
      role="button"
      aria-label="On-chain progress"
      aria-expanded={open}
      onClick={() => setOpen(!open)}
    >
      <svg className="chain-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
      </svg>
      <div className="chain-title">
        Chain{' '}
        {roomId !== null ? (
          <span className="sim live">Sepolia · room {String(roomId)}</span>
        ) : (
          <span className="sim">simulated</span>
        )}
      </div>
      {chain.map((s, i) => (
        <div key={i} className={`chain-step ${s.state} ${i === current ? 'current' : ''}`}>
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
    <div className="roster many">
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

export function CaptionBar() {
  const caption = useCaption((s) => s.caption)
  if (!caption) return null
  return (
    <div key={caption.id} className={`caption ${caption.who}`}>
      <span className="caption-who">{caption.speaker}</span>
      <span className="caption-text">{caption.text}</span>
    </div>
  )
}

export function SoundToggle() {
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
      <MenuButton />
      <button
        className={`sound ${voice ? '' : 'off'}`}
        title="Commentary voice (V). Captions stay on."
        aria-label={voice ? 'Turn the commentary voice off' : 'Turn the commentary voice on'}
        onClick={() => setVoice(!voice)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 5h16v10H9l-5 4z" />
          {!voice && <path d="M3 3l18 18" />}
        </svg>
        <span className="lbl">{voice ? 'Voice on' : 'Voice off'}</span>
      </button>
      <button
        className={`sound ${muted ? 'off' : ''}`}
        title="All sound (M)"
        aria-label={muted ? 'Turn sound on' : 'Turn sound off'}
        onClick={() => {
          score.setMuted(!muted)
          setMuted(!muted)
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 9h4l5-4v14l-5-4H4z" />
          {muted ? <path d="M16 9l5 6M21 9l-5 6" /> : <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />}
        </svg>
        <span className="lbl">{muted ? 'Sound off' : 'Sound on'}</span>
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
              Enter the game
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
                  {st.timedOut ? (
                    <>
                      <b>Time's up.</b> {timeUpText(st.timedOut)}
                    </>
                  ) : st.bumpedBy !== null && st.myPick === null ? (
                    <>
                      <b>{CAST[st.bumpedBy].name} took your tile.</b> Pick another one.
                    </>
                  ) : (
                    <>
                      <b>Pick a tile.</b>{' '}
                      {st.round === 1
                        ? 'Some are trapdoors. Everyone sees where everyone stands; only the floor is secret.'
                        : `${st.round >= ESCALATE_ROUND ? 'Danger is up: each tile now has about a 1 in 4 chance of a new hidden trapdoor this round (it was 1 in 8).' : 'New hidden trapdoors were added this round (about 1 tile in 8), even under tiles that held before.'} ${TILE_COUNT - st.holes.size} tiles still in play.`}
                    </>
                  )}
                  <Timer left={left} />
                </div>
                {st.online ? (
                  <button className="cta" disabled={st.myPick === null || st.sending || st.picks[ME] >= 0} onClick={st.lockIn}>
                    {st.picks[ME] >= 0 ? 'Locked in on-chain' : st.sending ? 'Sending to Sepolia…' : st.myPick === null ? `${TAP} a tile` : 'Lock in'}
                  </button>
                ) : (
                  <button className="cta" disabled={st.myPick === null || !st.botsDone} onClick={st.lockIn}>
                    {!st.botsDone ? 'Bots picking…' : st.myPick === null ? `${TAP} a tile` : 'Lock in'}
                  </button>
                )}
                {st.netError && <div className="net-error">{st.netError}</div>}
              </>
            ) : (
              <div className="prompt">
                <b>You're out of Game 1.</b> Watching round {st.round}: the others are picking.
                <Timer left={left} />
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
                <button className="cta" onClick={() => useShow.getState().goGame2(st.advancing!)}>
                  {st.advancing.includes(ME) ? 'On to Game 2' : 'Watch Game 2'}
                </button>
                {!st.online && (
                  <button className="cta ghost" onClick={st.replay}>
                    Play Game 1 again
                  </button>
                )}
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
