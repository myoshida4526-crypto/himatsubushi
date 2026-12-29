import { useMemo } from 'preact/hooks'
import { PuzzleGame } from '../../game/PuzzleGame.tsx'
import { store } from '../../storage/app-store.ts'
import { Screen } from '../../ui/Screen.tsx'
import { quizDefinition } from './definition.tsx'
import { useBank } from './load-bank.ts'

export function QuizGame() {
  const bank = useBank()
  const definition = useMemo(() => (bank && bank !== 'failed' ? quizDefinition(bank, store) : undefined), [bank])
  if (definition) return <PuzzleGame key="quiz" definition={definition} store={store} />
  return (
    <Screen title="クイズ">
      {bank === 'failed'
        ? <p class="notice" role="alert">問題を読み込めませんでした。アプリを開き直してください。</p>
        : <p role="status">問題を読み込んでいます…</p>}
    </Screen>
  )
}
