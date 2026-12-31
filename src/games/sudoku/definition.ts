import type { PuzzleDefinition } from '../../game/PuzzleGame.tsx'
import { STATE_FORMATS } from '../../games.ts'
import { SIZES, type Size } from './board.ts'
import { createPuzzle, LEVELS, type Level } from './generator.ts'
import { isRevealed, isSolved, newGame, reveal, type SudokuState } from './state.ts'
import { SudokuBoard } from './SudokuBoard.tsx'

const LEVEL_NAMES: Record<Level, string> = { easy: 'やさしい', normal: 'ふつう', hard: 'むずかしい' }

/** id は累計記録の区分にも使うため、公開後は変えない */
const VARIANTS = SIZES.flatMap((size) => LEVELS.map((level) => ({
  id: `${size}-${level}`, size, level,
  group: `${size}×${size}`, short: LEVEL_NAMES[level], label: `${size}×${size} ${LEVEL_NAMES[level]}`,
})))

const create = (variant: string) => {
  const { size, level }: { size: Size; level: Level } = VARIANTS.find((v) => v.id === variant)!
  return newGame(size, createPuzzle(size, level))
}

export const sudoku: PuzzleDefinition<SudokuState> = {
  gameId: 'sudoku', title: '数独', formatVersion: STATE_FORMATS.sudoku, variants: VARIANTS,
  create, isCleared: isSolved, Board: SudokuBoard,
  answer: { reveal, isRevealed },
}
