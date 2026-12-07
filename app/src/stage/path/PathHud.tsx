import { useProgress } from '@react-three/drei'
import { score } from '../../audio/score'
import { CaptionBar, ChainList, SoundToggle, TAP, Timer, useTicker } from '../Hud'
import { SeatGlyph } from '../SeatGlyph'
import { useShow } from '../show'
import { CAST, ME } from '../trapdoor/round'
import { PROWS, ROUND_CAP, key, myOdds, scanMinLeft, usePath } from './path'

function Roster() {
  const st = usePath()
  const shown = new Set(st.phase === 'reveal' ? st.revealOrder.slice(0, st.revealed) : [])
  const status = (seat: number): [string, string] => {
    if (st.advancing) return st.advancing.includes(seat) ? ['safe', 'through'] : ['out', 'out']
    if (st.row[seat] >= PROWS && !shown.has(seat)) return ['safe', 'across']
    if (st.phase === 'reveal' && st.revealOrder.includes(seat)) {
      if (!shown.has(seat)) return ['sealed', 'step sent']
      return st.advanced[seat] ? ['safe', st.row[seat] >= PROWS ? 'across!' : 'up a row'] : ['out', 'crumbled']
    }
    if (st.phase === 'choosing') return st.locked[seat] ? ['sealed', 'step sent'] : ['thinking', '…']
    if (st.phase === 'stepping' || st.phase === 'checking') return ['sealed', 'step sent']
    return ['thinking', '']
  }
  return (
    <div className="roster">
      {st.runners.map((seat) => {
        const c = CAST[seat]
        const [cls, label] = status(seat)
        return (
          <div key={c.id} className={`seat ${cls} ${seat === ME ? 'me' : ''}`} style={{ ['--seat' as string]: c.color }}>
            <SeatGlyph glyph={c.glyph} color={c.color} size={18} />
            <span className="seat-name">{seat === ME ? 'You' : c.name}</span>
            <span className="seat-row">
              {st.row[seat] >= PROWS ? (
                '✓'
              ) : (
                <>
                  <span className="long">row </span>
                  {st.row[seat]}/{PROWS}
                </>
              )}
            </span>
            <span className="seat-status">{label}</span>
          </div>
        )
      })}
    </div>
  )
}

function LowerThird() {
  const st = usePath()
  if (st.phase !== 'reveal' || st.revealed === 0) return null
  const seat = st.revealOrder[st.revealed - 1]
  const c = CAST[seat]
  const ok = st.advanced[seat]
  return (
    <div key={st.revealed} className="lower-third pop" style={{ ['--seat' as string]: c.color }}>
      <div className="lt-seat">
        <SeatGlyph glyph={c.glyph} color={c.color} size={14} /> {c.name.toUpperCase()}
        {seat === ME ? ' · YOU' : ''}
      </div>
      <div className={`lt-state ${ok ? 'ok' : 'bad'}`}>
        {ok ? (st.row[seat] >= PROWS ? 'Across!' : `Up to row ${st.row[seat]}`) : 'Pillar crumbles'}
      </div>
    </div>
  )
}

async function enter() {
  try {
    await score.start()
  } catch (e) {
    console.warn('audio failed to start', e)
  }
  usePath.getState().ready()
}

export function PathHud() {
  const st = usePath()
  const carriedOver = useShow((s) => s.carriedOver)
  const { active, progress } = useProgress()
  useTicker(st.phase === 'choosing' || !!st.scanning)
  const myRow = st.row[ME]
  const playing = myRow >= 0 && myRow < PROWS
  const across = myRow >= PROWS
  const left = Math.max(0, Math.ceil(st.phaseLength - (performance.now() / 1000 - st.phaseAt)))
  const odds = myOdds(st)
  const focus = st.hover ?? st.myPick
  // Your latest hint, if it is about the row you're still on.
  const miss = st.lastMiss && st.lastMiss.row === myRow ? st.known.get(key(myRow, st.lastMiss.col)) : undefined
  const hint = miss === 'left' || miss === 'right' ? { side: miss, col: st.lastMiss!.col } : null
  const canScan = !st.scanUsed[ME] && st.myPick !== null && !st.scanning && left >= scanMinLeft(st.online)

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
            <div className="brand-sub">Building the Hidden Path · {Math.round(progress)}%</div>
          )}
          <div className="brand-sub dim">Game 2 practice · sound on</div>
        </div>
      )}
      {st.phase === 'intro' && performance.now() / 1000 - st.phaseAt < 4 && (
        <div className="title-card">
          <div className="tc-small">Game 2</div>
          <div className="tc-big">Hidden Path</div>
        </div>
      )}

      <header className="brand">
        <div className="brand-mark small">JUMBLE GAMES</div>
        <div className="brand-sub">
          {st.round > 0 ? `Round ${st.round} of ${ROUND_CAP} · ` : ''}Hidden Path
        </div>
      </header>

      {st.phase !== 'loading' && st.phase !== 'intro' && <Roster />}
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
            (playing ? (
              <>
                <div className="prompt">
                  {st.locked[ME] ? (
                    <>
                      <b>You've jumped.</b> You're on your pillar; it holds until the chain decides. Waiting for the others.
                    </>
                  ) : st.scanning ? (
                    <>
                      <b>Scanning…</b> The chain checks that pillar and decrypts the answer for you alone.
                    </>
                  ) : st.lastScan ? (
                    st.lastScan.safe ? (
                      <>
                        <b>Scan: that pillar is safe.</b> Only you know. Step on it?
                      </>
                    ) : (
                      <>
                        <b>Scan: that pillar would crumble.</b> Pick another one. Only you know this.
                      </>
                    )
                  ) : focus !== null ? (
                    <>
                      <b>
                        Column {focus + 1}: about {Math.round(odds[focus] * 100)}% safe
                      </b>{' '}
                      from what you know. Each row hides 2 safe pillars side by side.
                    </>
                  ) : st.round === 1 ? (
                    <>
                      <b>Pick a pillar in the next row.</b> Each row hides 2 safe pillars side by side; row to row the
                      pair shifts at most 2 columns. Miss, and only you learn which side the path is on.
                    </>
                  ) : hint ? (
                    <>
                      <b>Your hint: the path is to the {hint.side} of column {hint.col + 1}.</b> Only you can see
                      this. Brighter pillars are likelier.
                    </>
                  ) : (
                    <>
                      <b>Row {myRow + 1} of {PROWS}.</b> Every miss tells you which side the path is on. Brighter
                      pillars are likelier. Nobody else sees your column.
                    </>
                  )}
                  <Timer left={left} />
                </div>
                <button
                  className="cta ghost"
                  disabled={!canScan || st.locked[ME]}
                  title="Once per game: privately test the selected pillar without stepping on it"
                  onClick={st.scan}
                >
                  {st.scanUsed[ME] ? (st.scanning ? 'Scanning…' : 'Scan used') : 'Scan it (1 left)'}
                </button>
                <button className="cta" disabled={st.myPick === null || st.locked[ME] || !!st.scanning || st.sending} onClick={st.lockIn}>
                  {st.locked[ME] ? 'On your pillar…' : st.sending ? 'Encrypting & sending…' : st.myPick === null ? `${TAP} a pillar` : 'Jump'}
                </button>
                {st.netError && <div className="net-error">{st.netError}</div>}
              </>
            ) : (
              <div className="prompt">
                {across ? (
                  <>
                    <b>You're across!</b> Waiting for the others: the first 2 across go to the final.
                  </>
                ) : (
                  <>
                    <b>Watching the Hidden Path.</b> You see who moves up a row, never which pillar.
                  </>
                )}
                <Timer left={left} />
              </div>
            ))}
          {(st.phase === 'stepping' || st.phase === 'checking') && (
            <div className="prompt dark">
              {playing
                ? 'Your step is encrypted. The chain checks it against the hidden path; nobody sees your column.'
                : 'The chain is checking every encrypted step against the hidden path.'}
            </div>
          )}
          {st.phase === 'results' &&
            (st.advancing ? (
              <>
                <div className={`verdict ${st.advancing.includes(ME) ? 'ok' : 'bad'}`}>
                  {st.advancing.includes(ME)
                    ? 'You go through to the final'
                    : st.runners.includes(ME)
                      ? 'Your tournament ends here'
                      : 'The finalists are decided'}
                </div>
                <button className="cta" onClick={() => useShow.getState().goGame3(st.advancing!)}>
                  {st.advancing.includes(ME) ? 'On to the final' : 'Watch the final'}
                </button>
                {!st.online && (
                  <button className="cta ghost" onClick={st.replay}>
                    Play Game 2 again
                  </button>
                )}
              </>
            ) : (
              <div className={`verdict ${across ? 'ok' : st.advanced[ME] ? 'ok' : 'bad'}`}>
                {!st.runners.includes(ME)
                  ? `Round ${st.round} done`
                  : across
                    ? "You're across"
                    : st.advanced[ME]
                      ? `You're on row ${myRow}`
                      : hint
                        ? `You stay on your row · the path is to your ${hint.side}`
                        : 'You stay on your row'}
              </div>
            ))}
        </div>
      </div>
    </div>
  )
}
