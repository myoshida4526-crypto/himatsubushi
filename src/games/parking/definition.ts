import type { PuzzleDefinition } from '../../game/PuzzleGame.tsx'
import { STATE_FORMATS } from '../../games.ts'
import { createSupply } from '../../game/supply.ts'
import { createPuzzle, type Level, type Puzzle } from './generator.ts'
import { ParkingBoard } from './ParkingBoard.tsx'
import { isCleared, movesOf, newGame, shortestFromStart, type ParkingState } from './state.ts'

const nextPuzzle = createSupply<Level, Puzzle>(
  () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), createPuzzle,
)

/** id は累計記録の区分にも使うため、公開後は変えない */
const VARIANTS: { id: Level; label: string }[] = [
  { id: 'easy', label: 'やさしい' }, { id: 'normal', label: 'ふつう' }, { id: 'hard', label: 'むずかしい' },
]

export const parking: PuzzleDefinition<ParkingState> = {
  gameId: 'parking', title: '駐車場脱出パズル', formatVersion: STATE_FORMATS.parking, variants: VARIANTS,
  create: async (variant) => newGame(await nextPuzzle(variant as Level)),
  isCleared,
  stats: (state) => [
    { label: '移動回数', value: `${movesOf(state)}回` },
    { label: '最短手数', value: `${shortestFromStart(state)}回` },
  ],
  Board: ParkingBoard,
  replayable: true,
}
