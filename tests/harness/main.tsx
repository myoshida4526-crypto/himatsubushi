import { render } from 'preact'
import { PuzzleGame, type PuzzleDefinition } from '../../src/game/PuzzleGame.tsx'
import { store } from '../../src/storage/app-store.ts'
import '../../src/style.css'

const definition: PuzzleDefinition<number> = {
  gameId: 'sudoku',
  title: 'テスト用ゲーム',
  formatVersion: 1,
  variants: [
    { id: 'easy', label: 'やさしい' }, { id: 'normal', label: 'ふつう' }, { id: 'broken', label: '失敗' },
  ],
  create: async (variant) => {
    if (variant === 'broken') throw new Error('作成失敗')
    return 0
  },
  isCleared: (taps) => taps >= 3,
  stats: (taps) => [{ label: '押した回数', value: `${taps}回` }],
  Board: ({ state, update }) => (
    <>
      <p data-testid="taps">{state}</p>
      <button type="button" onClick={() => update(state + 1)}>押す</button>
    </>
  ),
}

render(<PuzzleGame definition={definition} store={store} />, document.getElementById('app')!)
