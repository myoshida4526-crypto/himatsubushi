import { expect, test } from 'vitest'
import { boxOf, completedDigits, conflicts, SIZES, unitsOf } from '../../src/games/sudoku/board.ts'
import { createPuzzle, LEVELS, meetsLevel, RULES } from '../../src/games/sudoku/generator.ts'
import { countSolutions, solveWith } from '../../src/games/sudoku/solver.ts'
import { bruteForce, seeded } from './sudoku-helpers.ts'

test('ブロックは 4×4が2×2、6×6が2行×3列、9×9が3×3', () => {
  expect(SIZES.map((size) => [size, boxOf(size)])).toEqual([
    [4, { rows: 2, cols: 2 }], [6, { rows: 2, cols: 3 }], [9, { rows: 3, cols: 3 }],
  ])
  // 6×6の左上のブロック:1行目の3マスと2行目の3マス
  expect(unitsOf(6)).toContainEqual([0, 1, 2, 6, 7, 8])
  for (const size of SIZES) {
    expect(unitsOf(size)).toHaveLength(size * 3)
    for (let cell = 0; cell < size * size; cell++) {
      expect(unitsOf(size).filter((u) => u.includes(cell))).toHaveLength(3)
    }
  }
})

test('行・列・ブロックの重複をそれぞれ見つけ、空欄は無視する', () => {
  const at = (...cells: number[]) => {
    const values = Array<number>(16).fill(0)
    for (const c of cells) values[c] = 1
    return [...conflicts(4, values)].sort((a, b) => a - b)
  }
  expect(at(0, 3)).toEqual([0, 3])
  expect(at(0, 12)).toEqual([0, 12])
  expect(at(0, 5)).toEqual([0, 5])
  expect(at(0, 6)).toEqual([])
  expect(at()).toEqual([])
})

test.each(SIZES)('盤面の大きさ%iで、必要な個数が重複なくそろった数字だけを「配置済み」とする', (size) => {
  const { solution } = createPuzzle(size, 'easy', seeded(size))
  const digits = Array.from({ length: size }, (_, i) => i + 1)
  expect([...completedDigits(size, solution)].sort()).toEqual(digits)
  expect([...completedDigits(size, solution.map(() => 0))]).toEqual([])
  for (const d of digits) {
    const cell = solution.indexOf(d)
    const other = (d % size) + 1
    // 1つ消すと、その数字だけが未配置に戻る
    expect(completedDigits(size, solution.with(cell, 0)).has(d)).toBe(false)
    expect(completedDigits(size, solution.with(cell, 0)).size).toBe(size - 1)
    // 別の数字に書き換えると、足りない数字も、多すぎる数字も未配置になる
    const replaced = completedDigits(size, solution.with(cell, other))
    expect([replaced.has(d), replaced.has(other)]).toEqual([false, false])
    // 個数がちょうどでも、重複していれば未配置とする
    const swapped = solution.with(cell, 0).with(solution.indexOf(other), d)
    expect(swapped.filter((v) => v === d)).toHaveLength(size)
    expect(completedDigits(size, swapped).has(d)).toBe(false)
  }
})

test('解の個数を、0個・1個・2個以上で見分ける', () => {
  const full = [1, 2, 3, 4, 3, 4, 1, 2, 2, 1, 4, 3, 4, 3, 2, 1]
  expect(countSolutions(4, full)).toBe(1)
  // 1と2を入れ替えられる長方形を空ける
  expect(countSolutions(4, full.map((v, i) => ([0, 1, 8, 9].includes(i) ? 0 : v)))).toBe(2)
  // 1行目に4が残っているのに、4を置ける場所がない
  expect(countSolutions(4, [1, 2, 3, 0, 0, 0, 0, 4, ...Array<number>(8).fill(0)])).toBe(0)
  // 最初から重複している
  expect(countSolutions(4, [1, 1, ...Array<number>(14).fill(0)])).toBe(0)
})

test('基本的な解き方では決まらない盤面を、解けたことにしない', () => {
  expect(solveWith(9, Array<number>(81).fill(0), 'cell').solved).toBe(false)
})

const kinds = SIZES.flatMap((size) => LEVELS.map((level) => ({ size, level })))

test.each(kinds)('$size×$size $level:唯一解で、難易度の基準を満たす', ({ size, level }) => {
  const random = seeded(size * 100 + LEVELS.indexOf(level))
  const seen = new Set<string>()
  for (let n = 0; n < 40; n++) {
    const { givens, solution } = createPuzzle(size, level, random)
    const [min, max] = RULES[size][level].clues
    const clues = givens.filter(Boolean).length
    expect(clues).toBeGreaterThanOrEqual(min)
    expect(clues).toBeLessThanOrEqual(max)
    expect(meetsLevel(size, level, givens)).toBe(true)
    expect(givens.every((v, i) => v === 0 || v === solution[i])).toBe(true)
    // アプリの解法とは独立した総当たりで、解が1つだけで、正解と一致することを確かめる。
    expect(bruteForce(size, givens)).toEqual([solution])
    seen.add(givens.join(''))
  }
  expect(seen.size).toBe(40)
}, 60_000)

test('9×9のやさしいは、最初の数字が50〜55個で、最初から多くのマスが決まる', () => {
  expect(RULES[9].easy.clues).toEqual([50, 55])
  const random = seeded(9)
  for (let n = 0; n < 40; n++) {
    const { givens } = createPuzzle(9, 'easy', random)
    // 他のマスを埋めなくても、入る数字が1つに決まる空欄
    const open = givens.flatMap((v, i) => (v ? [] : [i])).filter((i) =>
      new Set(unitsOf(9).filter((u) => u.includes(i)).flatMap((u) => u.map((c) => givens[c])).filter(Boolean)).size === 8)
    expect(open.length).toBeGreaterThanOrEqual(8)
  }
})

test('難しくなるほど最初の数字が減り、必要な解き方が増える', () => {
  for (const size of SIZES) {
    const [easy, normal, hard] = LEVELS.map((level) => RULES[size][level])
    expect(easy.clues[0]).toBeGreaterThan(normal.clues[1])
    expect(normal.clues[0]).toBeGreaterThan(hard.clues[1])
  }
})
