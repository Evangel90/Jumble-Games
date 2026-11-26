import { CastPreview } from './preview/CastPreview'
import { JumblerPreview } from './preview/JumblerPreview'
import { TrapdoorStage } from './stage/TrapdoorStage'

/**
 * Views until the full game shell exists:
 *   /                 Game 1 visual slice (simulated chain)
 *   /?view=cast       cast + animation check
 *   /?view=robot      the old robot placeholder
 */
export default function App() {
  const view = new URLSearchParams(window.location.search).get('view')
  if (view === 'cast') return <CastPreview />
  if (view === 'robot') return <JumblerPreview />
  return <TrapdoorStage />
}
