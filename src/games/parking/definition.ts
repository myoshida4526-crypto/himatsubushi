import type { PuzzleDefinition } from '../../game/PuzzleGame.tsx'
import type { Level } from './generator.ts'
import { ParkingBoard } from './ParkingBoard.tsx'
import { nextPuzzle } from './supply.ts'
import { isCleared, movesOf, newGame, shortestFromStart, type ParkingState } from './state.ts'

/** id は累計記録の区分にも使うため、公開後は変えない */
const VARIANTS: { id: Level; label: string }[] = [
  { id: 'easy', label: 'やさしい' }, { id: 'normal', label: 'ふつう' }, { id: 'hard', label: 'むずかしい' },
]

export const parking: PuzzleDefinition<ParkingState> = {
  gameId: 'parking', title: '駐車場脱出パズル', formatVersion: 1, variants: VARIANTS,
  create: async (variant) => newGame(await nextPuzzle(variant as Level)),
  isCleared,
  stats: (state) => [
    { label: '移動回数', value: `${movesOf(state)}回` },
    { label: '最短手数', value: `${shortestFromStart(state)}回` },
  ],
  Board: ParkingBoard,
  replayable: true,
}
