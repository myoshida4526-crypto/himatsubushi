import { useEffect, useState } from 'preact/hooks'
import { PuzzleGame } from './game/PuzzleGame.tsx'
import { GAMES } from './games.ts'
import { parking } from './games/parking/definition.ts'
import { sudoku } from './games/sudoku/definition.ts'
import { waterSort } from './games/water/definition.ts'
import { store } from './storage/app-store.ts'
import { Home } from './ui/Home.tsx'
import { RecordsScreen } from './ui/RecordsScreen.tsx'
import { Screen } from './ui/Screen.tsx'
import { SettingsScreen } from './ui/SettingsScreen.tsx'

export function App() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const update = () => { setHash(location.hash); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])

  if (hash === '#/settings') return <SettingsScreen />
  if (hash === '#/records') return <RecordsScreen />
  if (hash === '#/game/sudoku') return <PuzzleGame key="sudoku" definition={sudoku} store={store} />
  if (hash === '#/game/parking') return <PuzzleGame key="parking" definition={parking} store={store} />
  if (hash === '#/game/water-sort') return <PuzzleGame key="water-sort" definition={waterSort} store={store} />
  const game = GAMES.find((g) => hash === `#/game/${g.id}`)
  if (game) return <Screen title={game.name}><p>ただいま準備中です</p></Screen>
  return <Home />
}
