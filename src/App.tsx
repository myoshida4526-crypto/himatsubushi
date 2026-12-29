import { useEffect, useState } from 'preact/hooks'
import { PuzzleGame } from './game/PuzzleGame.tsx'
import { parking } from './games/parking/definition.ts'
import { QuizGame } from './games/quiz/QuizGame.tsx'
import { QuizRecordsScreen } from './games/quiz/QuizRecordsScreen.tsx'
import { sudoku } from './games/sudoku/definition.ts'
import { waterSort } from './games/water/definition.ts'
import { Celebration } from './medals/Celebration.tsx'
import { MedalsScreen } from './medals/MedalsScreen.tsx'
import { store } from './storage/app-store.ts'
import { Home } from './ui/Home.tsx'
import { RecordsScreen } from './ui/RecordsScreen.tsx'
import { SettingsScreen } from './ui/SettingsScreen.tsx'

export function App() {
  return (
    <>
      <Route />
      <Celebration />
    </>
  )
}

function Route() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const update = () => { setHash(location.hash); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', update)
    // 起動してからここまでの間に移動していたら、その行き先に合わせる。
    setHash(location.hash)
    return () => window.removeEventListener('hashchange', update)
  }, [])

  if (hash === '#/settings') return <SettingsScreen />
  if (hash === '#/records') return <RecordsScreen />
  if (hash === '#/medals') return <MedalsScreen />
  if (hash === '#/game/sudoku') return <PuzzleGame key="sudoku" definition={sudoku} store={store} />
  if (hash === '#/game/parking') return <PuzzleGame key="parking" definition={parking} store={store} />
  if (hash === '#/game/water-sort') return <PuzzleGame key="water-sort" definition={waterSort} store={store} />
  if (hash === '#/game/quiz') return <QuizGame />
  if (hash === '#/records/quiz') return <QuizRecordsScreen />
  return <Home />
}
