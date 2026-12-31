import type { Size } from './board.ts'
import type { Puzzle } from './generator.ts'

type Cell = { value: number; memo: number; hinted: boolean }

/** 形を変えるときは、games.ts の STATE_FORMATS を増やし、storage/check.ts の検査も直す */
export type SudokuState = {
  size: Size
  givens: number[]
  solution: number[]
  values: number[]
  /** マスごとのメモ。数字dは d-1 番目のビット */
  memos: number[]
  /** ヒントで入った数字か */
  hinted: boolean[]
  /** 元に戻すための、操作前のマスの内容 */
  history: ({ cell: number } & Cell)[]
  /** 正解を表示して終えた。values は自分で入れた内容のまま残し、表示には solution を使う */
  revealed?: boolean
}

export const newGame = (size: Size, { givens, solution }: Puzzle): SudokuState => ({
  size, givens, solution,
  values: [...givens],
  memos: givens.map(() => 0),
  hinted: givens.map(() => false),
  history: [],
})

const cellAt = (s: SudokuState, cell: number): Cell =>
  ({ value: s.values[cell], memo: s.memos[cell], hinted: s.hinted[cell] })

const write = (s: SudokuState, cell: number, { value, memo, hinted }: Cell, history: SudokuState['history']) => ({
  ...s, history,
  values: s.values.with(cell, value),
  memos: s.memos.with(cell, memo),
  hinted: s.hinted.with(cell, hinted),
})

/** 初期配置のマスと、変化のない操作では、同じ状態をそのまま返す */
function change(s: SudokuState, cell: number, next: Cell): SudokuState {
  const before = cellAt(s, cell)
  if (s.givens[cell] || (before.value === next.value && before.memo === next.memo)) return s
  return write(s, cell, next, [...s.history, { cell, ...before }])
}

export const enter = (s: SudokuState, cell: number, digit: number) =>
  change(s, cell, { value: digit, memo: 0, hinted: false })

export const erase = (s: SudokuState, cell: number) => change(s, cell, { value: 0, memo: 0, hinted: false })

export const toggleMemo = (s: SudokuState, cell: number, digit: number) =>
  s.values[cell] ? s : change(s, cell, { value: 0, memo: s.memos[cell] ^ (1 << (digit - 1)), hinted: false })

export const hint = (s: SudokuState, cell: number) =>
  s.values[cell] ? s : change(s, cell, { value: s.solution[cell], memo: 0, hinted: true })

export function undo(s: SudokuState): SudokuState {
  const last = s.history.at(-1)
  return last ? write(s, last.cell, last, s.history.slice(0, -1)) : s
}

export const reveal = (s: SudokuState): SudokuState => ({ ...s, revealed: true })
export const isRevealed = (s: SudokuState) => s.revealed === true

/** 正解を表示した盤面で、そのマスの数字がどこから来たか */
export type Origin = 'given' | 'own' | 'hinted' | 'filled' | 'corrected'
export function originOf(s: SudokuState, cell: number): Origin {
  if (s.givens[cell]) return 'given'
  if (!s.values[cell]) return 'filled'
  if (s.values[cell] !== s.solution[cell]) return 'corrected'
  return s.hinted[cell] ? 'hinted' : 'own'
}

export const isSolved = (s: SudokuState) => !isRevealed(s) && s.values.every((v, i) => v === s.solution[i])
