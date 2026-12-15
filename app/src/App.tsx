import { useEffect, useState } from 'react'
import { CastPreview } from './preview/CastPreview'
import { JumblerPreview } from './preview/JumblerPreview'
import { TrapdoorStage } from './stage/TrapdoorStage'
import { PathStage } from './stage/path/PathStage'
import { DuelStage } from './stage/duel/DuelStage'
import { useShow } from './stage/show'
import { Lobby } from './lobby/Lobby'
import { useNet } from './chain/net'
import { ChainDriver, attachShow } from './chain/OnlineShow'
import { applySeat } from './front/profile'
import { score } from './audio/score'
import { GameIdent } from './stage/GameIdent'
import { GameMenu } from './stage/GameMenu'
import { TabGate } from './front/TabGate'
import { SoundUnlock } from './stage/SoundUnlock'

/**
 * Views:
 *   /                 title screen: play online (Sepolia) or practice offline
 *   /?room=N          join / rejoin online room N
 *   /?practice        straight into the offline practice (Game 1)
 *   /?game=2|3        offline practice of Game 2 / the final
 *   /?game=2&watch    offline Game 2 seen from the audience (you didn't qualify)
 *   /?view=cast       cast + animation check
 *   /?view=robot      the old robot placeholder
 */
const params = new URLSearchParams(window.location.search)
const direct = params.has('practice') || params.has('game')

export default function App() {
  const view = params.get('view')
  const [screen, setScreen] = useState<'title' | 'practice' | 'online'>(direct ? 'practice' : 'title')
  const live = useNet((s) => s.mode === 'online' && s.seat >= 0 && !!s.room && s.room.stage >= 1 && s.room.stage <= 3)
  const game = useShow((s) => s.game)
  const carried = useShow((s) => s.carriedOver)
  // The host started (or we re-attached to a running room): put its current game on screen.
  useEffect(() => {
    if (screen === 'title' && live) {
      attachShow()
      setScreen('online')
    }
  }, [screen, live])

  if (view === 'cast') return <CastPreview />
  if (view === 'robot') return <JumblerPreview />
  if (screen === 'title')
    return (
      <>
        <TabGate />
        <Lobby
        onPractice={(seat, game) => {
          applySeat(seat)
          // Start where the player chose: Game 2 with three random rivals, or the final against one.
          const others = [0, 1, 2, 3, 4, 5, 6, 7].filter((x) => x !== seat).sort(() => Math.random() - 0.5)
          useShow.setState({
            game,
            runners: game === 2 ? [seat, ...others.slice(0, 3)].sort((a, b) => a - b) : [],
            finalists: game === 3 ? [seat, others[0]] : [],
          })
          // Audio already started on the menus: go straight into the show, no "Enter" click.
          useShow.setState({ carriedOver: score.started })
          setScreen('practice')
        }}
      />
      </>
    )
  const stage = game === 3 ? <DuelStage key="g3" /> : game === 2 ? <PathStage key="g2" /> : <TrapdoorStage key="g1" />
  return (
    <>
      {screen === 'online' && <ChainDriver />}
      {stage}
      <GameIdent game={game} skipFirst={direct} />
      <GameMenu />
      {carried && <SoundUnlock />}
      <TabGate />
    </>
  )
}
