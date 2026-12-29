import type { PuzzleDefinition } from '../../game/PuzzleGame.tsx'
import { STATE_FORMATS } from '../../games.ts'
import { createSupply } from '../../game/supply.ts'
import { createPuzzle, type Level } from './generator.ts'
import { isCleared, movesOf, newGame, type WaterState } from './state.ts'
import type { Tube } from './tubes.ts'
import { WaterBoard } from './WaterBoard.tsx'

const nextPuzzle = createSupply<Level, Tube[]>(
  () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), createPuzzle,
)

/** id は累計記録の区分にも使うため、公開後は変えない */
const VARIANTS: { id: Level; label: string }[] = [
  { id: 'easy', label: 'やさしい' }, { id: 'normal', label: 'ふつう' }, { id: 'hard', label: 'むずかしい' },
]

export const waterSort: PuzzleDefinition<WaterState> = {
  gameId: 'water-sort', title: 'ウォーターソートパズル', formatVersion: STATE_FORMATS['water-sort'], variants: VARIANTS,
  create: async (variant) => newGame(await nextPuzzle(variant as Level)),
  isCleared,
  stats: (state) => [{ label: '移動回数', value: `${movesOf(state)}回` }],
  Board: WaterBoard,
}
