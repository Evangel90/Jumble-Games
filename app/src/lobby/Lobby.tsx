import { useCallback, useEffect, useState } from 'react'
import { useProgress } from '@react-three/drei'
import { SeatGlyph } from '../stage/SeatGlyph'
import { CAST } from '../stage/trapdoor/round'
import { FUND_ETH, LOW_ETH, ethText, recoveryLink, useSession } from '../chain/session'
import { useTabLock } from '../chain/tabLock'
import { savedRoom, useNet } from '../chain/net'
import { warmUp } from '../chain/zama'
import { score } from '../audio/score'
import { crowdReact } from '../stage/fx'
import { FrontScene, useFront } from '../front/FrontScene'
import { BIOS } from '../front/bios'
import { HowTo } from '../front/HowTo'
import { castAs, cleanNick, rememberSoloCast, useProfile } from '../front/profile'
import { isAddress, type Address } from 'viem'
import './lobby.css'

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`
const ZERO = '0x0000000000000000000000000000000000000000'

/** The first click anywhere unlocks audio: the house band starts under the menus. */
async function startAudio() {
  if (score.started) return
  try {
    await score.start()
    score.setPhase('choosing', 0)
  } catch (e) {
    console.warn('audio failed to start', e)
  }
}

type Panel = 'title' | 'select' | 'online'

/**
 * Front of house: the live Dome behind every menu. Title → (practice) contestant select →
 * the show; or (online) game key → room → the show. Practice runs in the browser on a
 * simulated chain; online play is a Tournament room on Sepolia.
 */
export type StartGame = 1 | 2 | 3

export function Lobby({ onPractice }: { onPractice: (seat: number, game: StartGame) => void }) {
  const [panel, setPanelState] = useState<Panel>(() => (savedRoom() !== null || useSession.getState().recovered ? 'online' : 'title'))
  // Menus are pages in the browser's history: Back (or a swipe back on a phone) goes up a level.
  const setPanel = (p: Panel) => {
    if (p === panel) return
    if (p === 'title' && window.history.state?.panel) window.history.back()
    else {
      window.history.pushState({ panel: p }, '')
      setPanelState(p)
    }
  }
  useEffect(() => {
    const onPop = (e: PopStateEvent) => setPanelState((e.state?.panel as Panel | undefined) ?? 'title')
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const [howTo, setHowTo] = useState(false)
  const [guide, setGuide] = useState(() => !seenGuide())
  const closeGuide = () => {
    markGuideSeen()
    setGuide(false)
  }
  const [ready, setReady] = useState(false)
  const { progress, active } = useProgress()
  const booting = !ready || (active && progress < 100)

  useEffect(() => {
    useFront.setState({ view: panel === 'select' ? 'select' : panel === 'online' ? 'lobby' : 'title' })
  }, [panel])
  useEffect(() => {
    if (panel === 'select') useFront.setState({ focus: useProfile.getState().seat })
  }, [panel])

  const onReady = useCallback(() => setReady(true), [])
  return (
    <div className="front" onPointerDown={() => void startAudio()} onKeyDown={() => void startAudio()}>
      <FrontScene onReady={onReady} />
      <div className="front-ui">
        <TopBar />
        {booting ? (
          <Boot progress={progress} />
        ) : panel === 'title' ? (
          <Title
            onOnline={() => setPanel('online')}
            onPractice={() => {
              crowdReact('cheer', 0.8)
              setPanel('select')
            }}
            onHowTo={() => setHowTo(true)}
            onGuide={() => setGuide(true)}
          />
        ) : panel === 'select' ? (
          <Select
            kicker="Offline demo · choose your contestant"
            goLabel="Start the show"
            note="Simulated in your browser: no wallet, nothing sent on-chain. Stats are flavour only: every contestant plays by the same rules."
            onBack={() => setPanel('title')}
            onGo={onPractice}
          />
        ) : (
          <Online onBack={() => setPanel('title')} />
        )}
        {howTo && <HowTo onClose={() => setHowTo(false)} />}
        {!booting && panel === 'title' && guide && (
          <Guide
            onClose={closeGuide}
            onDemo={() => {
              closeGuide()
              crowdReact('cheer', 0.8)
              setPanel('select')
            }}
          />
        )}
        <p className="disclaimer">This project is not audited, endorsed or operated by Zama. Use at your own risk.</p>
      </div>
    </div>
  )
}

const GUIDE_KEY = 'jumble.guided'
const seenGuide = () => {
  try {
    return localStorage.getItem(GUIDE_KEY) === '1'
  } catch {
    return false
  }
}
const markGuideSeen = () => {
  try {
    localStorage.setItem(GUIDE_KEY, '1')
  } catch {
    /* private mode */
  }
}

/** First visit: what each button on the title does, and that the whole show runs offline too. */
function Guide({ onClose, onDemo }: { onClose: () => void; onDemo: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return (
    <aside className="guide" role="dialog" aria-label="Quick guide">
      <div className="fo-panel-head">
        <span className="kicker">Welcome to the Jumble Dome</span>
        <button className="link" onClick={onClose} aria-label="Close the guide">
          ✕
        </button>
      </div>
      <p className="guide-lead">A 3D game-show stadium: 8 contestants, 3 games, 1 champion. Here's where to start.</p>
      <ol className="guide-steps">
        <li>
          <b>Play online</b>
          <span>
            The real game on Sepolia, every secret encrypted with Zama. Connect MetaMask or play as a guest, then invite friends or
            play <em>solo vs bots</em>, picking your contestant and the game to start at.
          </span>
        </li>
        <li>
          <b>How to play</b>
          <span>The rules of all three games in a minute.</span>
        </li>
        <li>
          <b>Offline demo</b>
          <span>
            The whole show in your browser: no wallet and nothing on-chain. Pick a contestant and start from the first game, Game 2 or the
            final.
          </span>
        </li>
        <li>
          <b>Sound</b>
          <span>Top right. The show has music and live commentary.</span>
        </li>
      </ol>
      <div className="lobby-row">
        <button className="menu-btn primary" onClick={onDemo}>
          <span className="menu-label">Try the offline demo</span>
        </button>
        <button className="chip-btn big" onClick={onClose}>
          Got it
        </button>
      </div>
    </aside>
  )
}

function TopBar() {
  const [muted, setMuted] = useState(score.isMuted)
  return (
    <div className="front-top">
      <div className="live-bug">
        <span className="dot" /> LIVE <span className="from">· JUMBLE DOME</span>
      </div>
      <button
        className="icon-btn"
        aria-label={muted ? 'Sound off' : 'Sound on'}
        title={muted ? 'Sound off' : 'Sound on'}
        onClick={() => {
          score.setMuted(!muted)
          setMuted(!muted)
        }}
      >
        {muted ? (
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
            <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
            <path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
            <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
            <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
          </svg>
        )}
      </button>
    </div>
  )
}

function Boot({ progress }: { progress: number }) {
  return (
    <div className="boot">
      <div className="boot-mark">JUMBLE GAMES</div>
      <div className="boot-bar">
        <span style={{ width: `${Math.max(4, progress)}%` }} />
      </div>
      <div className="boot-sub">Opening the Dome · {Math.round(progress)}%</div>
    </div>
  )
}

function Title({ onOnline, onPractice, onHowTo, onGuide }: { onOnline: () => void; onPractice: () => void; onHowTo: () => void; onGuide: () => void }) {
  return (
    <div className="title-block">
      <div className="kicker">Tonight · Live from the Dome</div>
      <h1 className="title-mark">
        JUMBLE
        <br />
        GAMES
      </h1>
      <p className="title-sub">Eight players. Three games. One champion. Every secret sealed on-chain with Zama.</p>
      <div className="menu">
        <button className="menu-btn primary hero" onClick={onOnline}>
          <span className="menu-label">Play online</span>
          <span className="menu-note">On Sepolia · every secret encrypted with Zama · friends or bots</span>
        </button>
        <button className="menu-btn quiet" onClick={onHowTo}>
          <span className="menu-label">How to play</span>
        </button>
      </div>
      <button className="link guide-link" onClick={onGuide}>
        New here? Quick guide
      </button>
      <button className="link offline-link" onClick={onPractice} title="Simulated in your browser: no encryption, nothing sent on-chain">
        Offline demo: simulated, nothing on-chain →
      </button>
    </div>
  )
}

const STARTS: { game: StartGame; label: string; note: string }[] = [
  { game: 1, label: 'Full show', note: '8 players, all three games' },
  { game: 2, label: 'Game 2', note: 'Hidden Path, 4 players' },
  { game: 3, label: 'Final', note: 'Cover Duel, 1 on 1' },
]

function Select({
  kicker,
  goLabel,
  note,
  busy = false,
  onBack,
  onGo,
}: {
  kicker: string
  goLabel: string
  note: string
  busy?: boolean
  onBack: () => void
  onGo: (seat: number, game: StartGame) => void
}) {
  const focus = useFront((s) => s.focus)
  const [game, setGame] = useState<StartGame>(1)
  const { nick, setNick, setSeat } = useProfile()
  const c = CAST[focus]
  const bio = BIOS[c.id]
  const pick = (s: number) => {
    const seat = (s + 8) % 8
    useFront.setState((f) => ({ focus: seat, cheer: f.cheer + 1 }))
    setSeat(seat)
    score.tick('pick')
    crowdReact('cheer', 0.55)
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return
      if (e.key === 'ArrowLeft') pick(focus - 1)
      if (e.key === 'ArrowRight') pick(focus + 1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <div className="select" style={{ ['--seat' as string]: c.color }}>
      <div className="select-head">
        <button className="link" onClick={onBack}>
          ← Back
        </button>
        <span className="kicker">{kicker}</span>
      </div>
      <div className="select-card">
        <button className="arrow" aria-label="Previous contestant" onClick={() => pick(focus - 1)}>
          ‹
        </button>
        <div className="who">
          <div className="who-seat">
            <SeatGlyph glyph={c.glyph} color={c.color} size={18} /> {c.seatName} seat
          </div>
          <div className="who-name">{c.name}</div>
          <div className="who-meta">
            {bio.age} · {bio.job}
          </div>
          <div className="who-line">“{bio.line}”</div>
          <div className="who-stats">
            {bio.stats.map(([k, v]) => (
              <div key={k} className="stat">
                <span>{k}</span>
                <i>
                  <b style={{ width: `${v * 20}%` }} />
                </i>
              </div>
            ))}
          </div>
        </div>
        <button className="arrow" aria-label="Next contestant" onClick={() => pick(focus + 1)}>
          ›
        </button>
      </div>
      <div className="seat-strip" role="listbox" aria-label="Contestants">
        {CAST.map((x) => (
          <button key={x.id} role="option" aria-selected={x.seat === focus} className={x.seat === focus ? 'on' : ''} style={{ ['--seat' as string]: x.color }} onClick={() => pick(x.seat)}>
            <SeatGlyph glyph={x.glyph} color={x.color} size={16} />
            <span>{x.name}</span>
          </button>
        ))}
      </div>
      <div className="select-go">
        <div className="start-at" role="radiogroup" aria-label="Where to start">
          <span>Start at</span>
          <div>
            {STARTS.map((o) => (
              <button key={o.game} role="radio" aria-checked={game === o.game} className={game === o.game ? 'on' : ''} title={o.note} onClick={() => setGame(o.game)}>
                {o.label}
              </button>
            ))}
          </div>
        </div>
        <label className="nick">
          <span>Your name on the show</span>
          <input value={nick} placeholder={c.name} maxLength={14} onChange={(e) => setNick(cleanNick(e.target.value))} />
        </label>
        <button
          className="menu-btn primary go"
          disabled={busy}
          onClick={() => {
            crowdReact('ovation', 1)
            onGo(focus, game)
          }}
        >
          <span className="menu-label">{goLabel}</span>
        </button>
      </div>
      <p className="fine">{note}</p>
    </div>
  )
}

function Online({ onBack }: { onBack: () => void }) {
  const s = useSession()
  const net = useNet()
  const [joinId, setJoinId] = useState('')
  const [emptying, setEmptying] = useState(false)
  const [solo, setSolo] = useState(false)
  const wanted = savedRoom()
  // The set follows the picker: the focused contestant on their pedestal.
  useEffect(() => {
    useFront.setState(solo ? { view: 'select', focus: useProfile.getState().seat } : { view: 'lobby' })
  }, [solo])

  // Start the FHE key download as soon as there's a session.
  useEffect(() => {
    if (s.status === 'ready') void warmUp()
  }, [s.status])

  // A room link (or a refresh mid-show): take the seat, or re-attach, once this tab holds the key.
  const lock = useTabLock((l) => l.state)
  useEffect(() => {
    if (s.status === 'ready' && lock === 'held' && wanted !== null && net.roomId === null && !net.busy && !net.error) void net.joinRoom(wanted)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.status, lock])

  // The set follows the room: your pedestal in focus, taken seats lit.
  useEffect(() => {
    const taken = net.room ? net.room.players.map((p, i) => (p !== ZERO ? i : -1)).filter((i) => i >= 0) : []
    useFront.setState({ taken, ...(net.seat >= 0 ? { focus: net.seat } : {}) })
  }, [net.room, net.seat])

  if (s.status !== 'ready')
    return (
      <div className="fo-panel">
        <div className="fo-panel-head">
          <button className="link" onClick={onBack}>
            ← Back
          </button>
          <span className="kicker">Play online · Sepolia</span>
        </div>
        <h3>Your game wallet</h3>
        <p>
          MetaMask signs one message (no transaction) to create a <b>game wallet</b> for the show. It signs your moves silently, so
          there are no pop-ups mid-game, and the same MetaMask account always gets the same game wallet back.
        </p>
        <div className="lobby-row">
          <button className="menu-btn primary" disabled={s.status === 'connecting'} onClick={() => void s.connect()}>
            <span className="menu-label">{s.status === 'connecting' ? 'Check your wallet…' : 'Connect MetaMask'}</span>
          </button>
          <button className="menu-btn" onClick={s.useGuest}>
            <span className="menu-label">Play as guest</span>
          </button>
        </div>
        {s.error && <div className="lobby-error">{s.error}</div>}
      </div>
    )

  const low = s.balance < LOW_ETH
  if (solo && net.roomId === null)
    return (
      <Select
        kicker="Solo on Sepolia · your contestant"
        goLabel={net.busy ? 'Setting up…' : 'Create my solo room'}
        note="You against bots, for real on Sepolia: every move is a transaction from your game wallet, with no pop-ups, and every secret is encrypted with Zama."
        busy={low || !!net.busy}
        onBack={() => setSolo(false)}
        onGo={async (character, game) => {
          castAs(character)
          // Saved the moment the room exists: the show attaches to it right away and reads it then.
          await useNet.getState().createPractice(game, (room) => rememberSoloCast(room, character))
          if (useNet.getState().roomId === null) castAs(0)
          setSolo(false)
        }}
      />
    )
  return (
    <div className="fo-panel">
      <div className="fo-panel-head">
        {net.roomId === null ? (
          <button className="link" onClick={onBack}>
            ← Back
          </button>
        ) : (
          // Out of the room, back to the room choice (create, solo, join).
          <button className="link" disabled={!!net.busy} onClick={net.leave}>
            ← Rooms
          </button>
        )}
        <span className="kicker">Play online · Sepolia</span>
      </div>
      <div className="lobby-key">
        <span>
          Game wallet <code>{short(s.burner!)}</code> · <b>{ethText(s.balance)} ETH</b>
        </span>
        <span className="lobby-key-actions">
          {s.guest ? (
            <button className="chip-btn" onClick={() => void navigator.clipboard.writeText(s.burner!)}>
              Copy address
            </button>
          ) : (
            <button className="chip-btn" onClick={() => void s.fund()}>
              Top up {FUND_ETH} ETH
            </button>
          )}
          <button className="chip-btn" onClick={() => void s.refresh()}>
            Refresh
          </button>
          <button
            className="chip-btn danger"
            disabled={!!net.busy}
            title="Your game wallet stays saved in this browser: connect again to get it back"
            onClick={() => {
              // A seat belongs to its game wallet: changing wallet means stepping out of the room first.
              if (net.roomId !== null) net.leave()
              s.signOut()
            }}
          >
            Disconnect wallet
          </button>
          <button className="chip-btn" disabled={!!net.busy || s.balance === 0n} onClick={() => setEmptying(!emptying)}>
            Empty wallet
          </button>
        </span>
      </div>
      {emptying && <EmptyWallet onDone={() => setEmptying(false)} />}
      {low && (
        <div className="lobby-warn">
          {s.guest
            ? 'This guest game wallet has no Sepolia ETH yet, so the rooms below are locked. Copy the address, send it a little Sepolia ETH (e.g. from a faucet), then press Refresh. Or press Disconnect wallet and connect MetaMask instead.'
            : 'Top up your game wallet with a little Sepolia ETH for gas. The rooms below unlock once it arrives.'}
        </div>
      )}

      {s.guest && <GuestRecovery recovered={s.recovered} />}

      {net.roomId === null ? (
        <>
          <h3>Pick a room</h3>
          <div className="lobby-row">
            <button
              className="menu-btn primary"
              disabled={low || !!net.busy}
              onClick={() => {
                castAs(0)
                void net.createRoom()
              }}
            >
              <span className="menu-label">Create a room</span>
              <span className="menu-note">Invite friends with a link</span>
            </button>
            <button className="menu-btn" disabled={low || !!net.busy} onClick={() => setSolo(true)}>
              <span className="menu-label">Solo vs bots</span>
              <span className="menu-note">Pick your contestant and where to start</span>
            </button>
          </div>
          <div className="lobby-row">
            <input inputMode="numeric" placeholder="Room number" value={joinId} onChange={(e) => setJoinId(e.target.value.replace(/\D/g, ''))} />
            <button
              className="chip-btn big"
              disabled={low || !joinId || !!net.busy}
              onClick={() => {
                castAs(0)
                void net.joinRoom(BigInt(joinId))
              }}
            >
              Join
            </button>
          </div>
        </>
      ) : (
        <RoomView />
      )}
      {net.busy && <div className="lobby-busy">{net.busy}</div>}
      {net.error && <div className="lobby-error">{net.error}</div>}
    </div>
  )
}

/** Send everything in the game wallet out: back to MetaMask, or (guests) to an address they give. */
function EmptyWallet({ onDone }: { onDone: () => void }) {
  const s = useSession()
  const inRoom = useNet((n) => n.roomId !== null)
  const [to, setTo] = useState('')
  const [state, setState] = useState<'ask' | 'sending' | 'sent'>('ask')
  const [sent, setSent] = useState(0n)
  const dest = s.owner ?? (isAddress(to.trim()) ? (to.trim() as Address) : null)
  return (
    <div className="lobby-warn">
      {state === 'sent' ? (
        <>
          Sent {ethText(sent)} ETH. Your game wallet is now empty.{' '}
          <button className="chip-btn" onClick={onDone}>
            Close
          </button>
        </>
      ) : (
        <>
          <div>
            {s.owner
              ? `Send all ${ethText(s.balance)} ETH in the game wallet back to your MetaMask account ${short(s.owner)}?`
              : `Send all ${ethText(s.balance)} ETH in the game wallet to this Sepolia address:`}{' '}
            A small network fee comes out of it.{inRoom ? ' You are in a room: with an empty game wallet you cannot make any more moves.' : ''}
          </div>
          <div className="lobby-row">
            {!s.owner && <input placeholder="0x… address to receive it" value={to} onChange={(e) => setTo(e.target.value)} spellCheck={false} />}
            <button
              className="chip-btn big"
              disabled={!dest || state === 'sending'}
              onClick={async () => {
                setState('sending')
                const amount = await s.sweep(dest!)
                setSent(amount)
                setState(amount > 0n ? 'sent' : 'ask')
              }}
            >
              {state === 'sending' ? 'Sending…' : 'Empty wallet'}
            </button>
            <button className="chip-btn" disabled={state === 'sending'} onClick={onDone}>
              Cancel
            </button>
          </div>
          {s.error && <div className="lobby-error">{s.error}</div>}
        </>
      )}
    </div>
  )
}

/** Guests have no wallet to recover their game wallet from: give them a link that does. */
function GuestRecovery({ recovered }: { recovered: boolean }) {
  const [copied, setCopied] = useState(false)
  const link = recoveryLink()
  if (!link) return null
  return (
    <details className="lobby-more recovery" open={recovered}>
      <summary>{recovered ? 'Guest game wallet restored from your recovery link ✓' : 'Save a recovery link for this guest game wallet'}</summary>
      <p className="fine">
        Open it in any browser to get this exact game wallet (and your seat) back, e.g. after clearing your browser or on another
        device. <b>Anyone with the link controls this game wallet and its ETH</b>, so keep it private.
      </p>
      <div className="lobby-row">
        <button
          className="chip-btn"
          onClick={() => {
            void navigator.clipboard.writeText(link)
            setCopied(true)
            setTimeout(() => setCopied(false), 1600)
          }}
        >
          {copied ? 'Copied' : 'Copy recovery link'}
        </button>
      </div>
    </details>
  )
}

function RoomView() {
  const net = useNet()
  const nick = useProfile((s) => s.nick)
  const [copied, setCopied] = useState(false)
  const room = net.room
  if (!room) return null
  const link = `${window.location.origin}${window.location.pathname}?room=${net.roomId}`
  const isHost = net.seat === 0
  const seated = room.players.filter((p) => p !== ZERO).length
  const me = net.seat >= 0 ? CAST[net.seat] : null
  return (
    <>
      <h3>
        Room #{String(net.roomId)}
        {me && (
          <span className="you-are" style={{ ['--seat' as string]: me.color }}>
            You play <SeatGlyph glyph={me.glyph} color={me.color} size={14} /> {nick.trim() || me.name}
          </span>
        )}
      </h3>
      <div className="lobby-row">
        <code className="lobby-link">{link}</code>
        <button
          className="chip-btn"
          onClick={() => {
            void navigator.clipboard.writeText(link)
            setCopied(true)
            setTimeout(() => setCopied(false), 1600)
          }}
        >
          {copied ? 'Copied' : 'Copy invite'}
        </button>
      </div>
      <div className="lobby-seats">
        {CAST.map((c, i) => {
          const p = room.players[i]
          const taken = p && p !== ZERO
          return (
            <div key={c.id} className={`lobby-seat ${taken ? 'taken' : ''} ${i === net.seat ? 'me' : ''}`} style={{ ['--seat' as string]: c.color }}>
              <SeatGlyph glyph={c.glyph} color={c.color} size={16} />
              <span>{c.name}</span>
              <small>{i === net.seat ? 'you' : taken ? short(p) : 'bot if empty'}</small>
            </div>
          )
        })}
      </div>
      {isHost ? (
        <button className="menu-btn primary" disabled={!!net.busy} onClick={() => void net.startRoom()}>
          <span className="menu-label">Start the show</span>
          <span className="menu-note">
            {seated} {seated === 1 ? 'player' : 'players'} + {8 - seated} bots
          </span>
        </button>
      ) : (
        <div className="lobby-busy">Waiting for the host to start… share the link to fill more seats.</div>
      )}
    </>
  )
}
