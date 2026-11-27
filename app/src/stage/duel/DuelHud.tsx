import { useProgress } from '@react-three/drei'
import { score } from '../../audio/score'
import { CaptionBar, ChainList, SoundToggle, Timer, useTicker } from '../Hud'
import { SeatGlyph } from '../SeatGlyph'
import { useShow } from '../show'
import { CAST, ME } from '../trapdoor/round'
import { useNet } from '../../chain/net'
import { MAX_HIDE, ROUND_CAP, START_MARBLES, VERDICT_AT, useDuel } from './duel'

const TOTAL = START_MARBLES * 2

function Plates() {
  const st = useDuel()
  const playing = st.finalists.includes(ME)
  const role = (seat: number) => (st.round === 0 ? '' : st.hider === seat ? 'hides' : 'calls')
  return (
    <div className="roster">
      {st.finalists.map((seat) => {
        const c = CAST[seat]
        const you = seat === ME
        // Your own pouch is decrypted for you; theirs you can only work out (20 minus yours).
        const count = you ? String(st.pouch[ME]) : playing ? `${TOTAL - st.pouch[ME]}` : '?'
        const status =
          st.champion !== null
            ? st.champion === seat
              ? 'champion'
              : 'runner-up'
            : st.phase === 'choosing'
              ? st.locked[seat]
                ? 'sealed'
                : role(seat)
              : role(seat)
        return (
          <div
            key={c.id}
            className={`seat ${st.champion === seat ? 'safe' : st.champion !== null ? 'out' : st.locked[seat] ? 'sealed' : 'thinking'} ${you ? 'me' : ''}`}
            style={{ ['--seat' as string]: c.color }}
            title={you ? 'Your pouch, decrypted for you only' : playing ? 'Their pouch: 20 minus yours (marbles only change hands)' : 'Pouches are private'}
          >
            <SeatGlyph glyph={c.glyph} color={c.color} size={18} />
            <span className="seat-name">{you ? 'You' : c.name}</span>
            <span className="seat-row">
              {count}
              {you || playing ? <span className="long"> marbles</span> : ''}
            </span>
            <span className="seat-status">{status}</span>
          </div>
        )
      })}
    </div>
  )
}

function LowerThird() {
  const st = useDuel()
  useTicker(st.phase === 'reveal')
  const v = st.verdict
  if (st.phase !== 'reveal' || !v || performance.now() / 1000 - st.revealAt < VERDICT_AT) return null
  const c = CAST[v.guesser]
  const playing = st.finalists.includes(ME)
  const youGain = playing && (v.right ? v.guesser === ME : v.hider === ME)
  return (
    <div key={st.round} className="lower-third pop" style={{ ['--seat' as string]: c.color }}>
      <div className="lt-seat">
        <SeatGlyph glyph={c.glyph} color={c.color} size={14} /> {(v.guesser === ME ? 'You' : c.name).toUpperCase()} CALLED {v.call.toUpperCase()}
      </div>
      <div className={`lt-state ${playing ? (youGain ? 'ok' : 'bad') : v.right ? 'ok' : 'bad'}`}>
        {v.right ? 'Right!' : 'Wrong!'}
        {playing ? ` ${youGain ? '+' : '−'}${v.paid}` : ''}
      </div>
      {!playing && (
        <div className="lt-sub">
          {v.right
            ? `${CAST[v.guesser].name} takes the vault from ${CAST[v.hider].name}`
            : `${CAST[v.guesser].name} pays ${CAST[v.hider].name}`}
        </div>
      )}
    </div>
  )
}

async function enter() {
  try {
    await score.start()
  } catch (e) {
    console.warn('audio failed to start', e)
  }
  useDuel.getState().ready()
}

export function DuelHud() {
  const st = useDuel()
  const carriedOver = useShow((s) => s.carriedOver)
  const { active, progress } = useProgress()
  useTicker(st.phase === 'choosing')
  const playing = st.finalists.includes(ME)
  const left = Math.max(0, Math.ceil(st.phaseLength - (performance.now() / 1000 - st.phaseAt)))
  const hiding = playing && st.hider === ME
  const maxHide = Math.min(MAX_HIDE, st.pouch[ME])
  const opp = st.finalists.find((s) => s !== ME) ?? st.finalists[1]
  const oppName = CAST[opp].name

  return (
    <div className="hud">
      {(st.phase === 'loading' || active) && !carriedOver && (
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
            <div className="brand-sub">Setting the table · {Math.round(progress)}%</div>
          )}
          <div className="brand-sub dim">The final practice · sound on</div>
        </div>
      )}
      {st.phase === 'intro' && performance.now() / 1000 - st.phaseAt < 4 && (
        <div className="title-card">
          <div className="tc-small">The final</div>
          <div className="tc-big">Marbles Duel</div>
        </div>
      )}

      <header className="brand">
        <div className="brand-mark small">JUMBLE GAMES</div>
        <div className="brand-sub">
          {st.round > 0 ? `Round ${st.round} of ${ROUND_CAP} · ` : ''}Marbles Duel
        </div>
      </header>

      {st.phase !== 'loading' && st.phase !== 'intro' && <Plates />}
      <ChainList chain={st.chain} />
      {st.phase !== 'loading' && <SoundToggle />}
      <LowerThird />

      <div className="bottom-stack">
        <CaptionBar />
        <div className="dock">
          {st.phase === 'intro' && (
            <button className="cta ghost" onClick={st.skipIntro}>
              Skip intro
            </button>
          )}
          {st.phase === 'choosing' &&
            (!playing ? (
              <div className="prompt">
                <b>
                  {CAST[st.hider].name} hides, {CAST[st.guesser].name} calls.
                </b>{' '}
                {CAST[st.hider].name} seals 1–10 marbles in the vault; {CAST[st.guesser].name} calls odd or even. Right: the
                caller takes them. Wrong: the caller pays that many. Nobody here sees the count.
                <Timer left={left} />
              </div>
            ) : st.locked[ME] ? (
              <div className="prompt">
                <b>Sealed.</b> {hiding ? `Your marbles are locked in the vault.` : `Your call is locked in.`} Waiting for {oppName}.
                <Timer left={left} />
              </div>
            ) : hiding ? (
              <>
                <div className="prompt">
                  <b>You hide.</b> Put 1–{maxHide} marbles in the vault. If {oppName} calls the parity right, they take them; wrong,
                  they pay you that many.
                  <Timer left={left} />
                </div>
                <div className="stepper">
                  <button className="cta ghost" disabled={st.myHide <= 1} onClick={() => st.setHide(st.myHide - 1)} aria-label="One fewer">
                    −
                  </button>
                  <span className="stepper-n">{Math.min(st.myHide, maxHide)}</span>
                  <button className="cta ghost" disabled={st.myHide >= maxHide} onClick={() => st.setHide(st.myHide + 1)} aria-label="One more">
                    +
                  </button>
                </div>
                <button className="cta" disabled={st.sending} onClick={st.lockIn}>
                  {st.sending ? 'Encrypting & sending…' : 'Seal the vault'}
                </button>
                {st.netError && <div className="net-error">{st.netError}</div>}
              </>
            ) : (
              <>
                <div className="prompt">
                  <b>You call.</b> {oppName} has sealed some marbles in the vault. Odd or even? Right: you take them. Wrong: you pay
                  that many.
                  <Timer left={left} />
                </div>
                <div className="stepper">
                  <button className={`cta ghost call odd ${st.myCall === 'odd' ? 'on' : ''}`} onClick={() => st.setCall('odd')}>
                    Odd
                  </button>
                  <button className={`cta ghost call even ${st.myCall === 'even' ? 'on' : ''}`} onClick={() => st.setCall('even')}>
                    Even
                  </button>
                </div>
                <button className="cta" disabled={st.myCall === null || st.sending} onClick={st.lockIn}>
                  {st.sending ? 'Encrypting & sending…' : st.myCall === null ? 'Pick odd or even' : `Seal: ${st.myCall}`}
                </button>
                {st.netError && <div className="net-error">{st.netError}</div>}
              </>
            ))}
          {(st.phase === 'stepping' || st.phase === 'checking') && (
            <div className="prompt dark">
              {playing
                ? 'Both moves are encrypted. The chain compares the parity without seeing the count or the call.'
                : `Both moves are sealed. The chain checks ${CAST[st.guesser].name}'s call against ${CAST[st.hider].name}'s hidden count without seeing either.`}
            </div>
          )}
          {st.phase === 'results' &&
            (st.champion !== null ? (
              <>
                <div className={`verdict ${st.champion === ME ? 'ok' : playing ? 'bad' : 'ok'}`}>
                  {st.champion === ME
                    ? 'You are the champion'
                    : playing
                      ? `${CAST[st.champion].name} wins the final`
                      : `${CAST[st.champion].name} is the champion`}
                </div>
                {!st.online && (
                  <button className="cta" onClick={st.replay}>
                    Play the final again
                  </button>
                )}
                <button
                  className="cta ghost"
                  onClick={() => {
                    useNet.getState().leave()
                    window.location.href = '/'
                  }}
                >
                  New tournament
                </button>
              </>
            ) : (
              <div className={`verdict ${playing ? (st.pouch[ME] >= TOTAL / 2 ? 'ok' : 'bad') : 'ok'}`}>
                {playing
                  ? st.pouch[ME] > TOTAL / 2
                    ? `You lead: ${st.pouch[ME]} to ${TOTAL - st.pouch[ME]}`
                    : st.pouch[ME] < TOTAL / 2
                      ? `You trail: ${st.pouch[ME]} to ${TOTAL - st.pouch[ME]}`
                      : 'Level: 10 each'
                  : `Round ${st.round} done`}
              </div>
            ))}
        </div>
      </div>
    </div>
  )
}
