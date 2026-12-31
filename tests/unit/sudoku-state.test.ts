import { expect, test } from 'vitest'
import {
  enter, erase, hint, isRevealed, isSolved, newGame, originOf, reveal, toggleMemo, undo, type SudokuState,
} from '../../src/games/sudoku/state.ts'

const solution = [1, 2, 3, 4, 3, 4, 1, 2, 2, 1, 4, 3, 4, 3, 2, 1]
/** 0〜3番が空欄 */
const start = () => newGame(4, { solution, givens: solution.map((v, i) => (i < 4 ? 0 : v)) })
const memoOf = (s: SudokuState, cell: number) => [1, 2, 3, 4].filter((d) => s.memos[cell] & (1 << (d - 1)))

test('数字の入力・上書き・消去ができ、元の状態は書き換えない', () => {
  const a = start()
  const b = enter(a, 0, 2)
  expect(b.values[0]).toBe(2)
  expect(enter(b, 0, 3).values[0]).toBe(3)
  expect(erase(b, 0).values[0]).toBe(0)
  expect(a.values[0]).toBe(0)
})

test('初期配置の数字は、どの操作でも変わらない', () => {
  const s = start()
  for (const act of [enter(s, 5, 1), erase(s, 5), toggleMemo(s, 5, 1), hint(s, 5)]) expect(act).toBe(s)
})

test('変化のない操作は履歴に残さない', () => {
  const s = enter(start(), 0, 2)
  expect(enter(s, 0, 2)).toBe(s)
  expect(erase(s, 1)).toBe(s)
  expect(toggleMemo(s, 0, 1)).toBe(s) // 数字が入ったマスにはメモを書かない
  expect(undo(start())).toEqual(start())
})

test('メモは複数書け、もう一度押すと消え、数字を入れると置き換わる', () => {
  let s = toggleMemo(toggleMemo(start(), 0, 1), 0, 3)
  expect(memoOf(s, 0)).toEqual([1, 3])
  expect(memoOf(toggleMemo(s, 0, 1), 0)).toEqual([3])
  expect(memoOf(erase(s, 0), 0)).toEqual([])
  s = enter(s, 0, 1)
  expect(memoOf(s, 0)).toEqual([])
  expect(memoOf(undo(s), 0)).toEqual([1, 3])
})

test('ヒントは空欄にだけ正解を入れ、使った印を残す', () => {
  const s = hint(start(), 0)
  expect(s.values[0]).toBe(1)
  expect(s.hinted[0]).toBe(true)
  expect(enter(s, 0, 2).hinted[0]).toBe(false)
  const wrong = enter(start(), 0, 4)
  expect(hint(wrong, 0)).toBe(wrong)
})

test('入力・メモ・消去・ヒントを、最初まで1つずつ元に戻せる', () => {
  const states = [start()]
  const act = (f: (s: SudokuState) => SudokuState) => states.push(f(states.at(-1)!))
  act((s) => toggleMemo(s, 0, 2)); act((s) => enter(s, 0, 2)); act((s) => erase(s, 0))
  act((s) => hint(s, 0)); act((s) => enter(s, 1, 4)); act((s) => enter(s, 1, 2))
  let s = states.pop()!
  while (states.length) {
    s = undo(s)
    expect(s).toEqual(states.pop())
  }
  expect(s).toEqual(start())
})

test('全マスが正しいときだけクリアになる', () => {
  let s = enter(enter(enter(start(), 0, 1), 1, 2), 2, 3)
  expect(isSolved(s)).toBe(false)
  expect(isSolved(enter(s, 3, 1))).toBe(false)
  expect(isSolved(enter(s, 3, 4))).toBe(true)
  s = start()
  for (let i = 0; i < 4; i++) s = hint(s, i)
  expect(isSolved(s)).toBe(true)
})

test('途中経過はそのまま保存・復元できる形になっている', () => {
  const s = hint(toggleMemo(start(), 0, 2), 1)
  expect(JSON.parse(JSON.stringify(s))).toEqual(s)
})

test('正解を表示すると、自分の入力を残したまま終わり、クリアにはならない', () => {
  const s = enter(start(), 0, 4)
  const shown = reveal(s)
  expect(isRevealed(s)).toBe(false)
  expect(isRevealed(shown)).toBe(true)
  expect(shown.values).toEqual(s.values)
  expect(isSolved(shown)).toBe(false)
  // 万一、すべて正しい盤面に表示済みの印が付いていても、クリアにしない
  expect(isSolved({ ...shown, values: [...solution] })).toBe(false)
  expect(JSON.parse(JSON.stringify(shown))).toEqual(shown)
})

test('初期配置・自力の正解・ヒント・補われた数字・訂正された数字を見分ける', () => {
  const s = reveal(toggleMemo(hint(enter(enter(start(), 0, 1), 1, 4), 2), 3, 2))
  expect([4, 0, 2, 3, 1].map((cell) => originOf(s, cell))).toEqual(['given', 'own', 'hinted', 'filled', 'corrected'])
})
