import { expect, test } from 'vitest'
import { createPuzzle, LEVELS, RULES } from '../../src/games/parking/generator.ts'
import { cellsOf, isEscaped, rangeOf, type Car, type Lot } from '../../src/games/parking/lot.ts'
import { nextMove, shortestMoves } from '../../src/games/parking/solver.ts'
import { shortestEscape } from './parking-helpers.ts'
import { seeded } from './sudoku-helpers.ts'

const car = (line: number, length: number, vertical: boolean): Car =>
  ({ line, length, vertical, kind: 'sedan', color: 'blue', flipped: false })
/** 5×5。赤い車(2行目の左端)の前を、縦の車が1台ふさぐ */
const lot: Lot = { size: 5, cars: [car(2, 2, false), car(3, 2, true)] }

test('車は前後の空いた範囲だけ動け、他の車と壁は越えられない', () => {
  expect(cellsOf(lot, [0, 1], 0)).toEqual([10, 11])
  expect(cellsOf(lot, [0, 1], 1)).toEqual([8, 13])
  expect(rangeOf(lot, [0, 1], 0)).toEqual([0, 1])
  expect(rangeOf(lot, [0, 1], 1)).toEqual([0, 3])
  expect(rangeOf(lot, [0, 0], 0)).toEqual([0, 3])
  // 赤い車が前に出ていると、縦の車は下へ通り抜けられない
  expect(rangeOf(lot, [2, 0], 1)).toEqual([0, 0])
})

test('赤い車が右端に着いたときだけ脱出とする', () => {
  expect(isEscaped(lot, [2, 0])).toBe(false)
  expect(isEscaped(lot, [3, 0])).toBe(true)
})

test('最短の移動回数を数え、何マス動かしても1回とする', () => {
  expect(shortestMoves(lot, [3, 0])).toBe(0)
  expect(shortestMoves(lot, [0, 0])).toBe(1)
  expect(shortestMoves(lot, [0, 1])).toBe(2)
  expect(nextMove(lot, [0, 0])).toEqual({ car: 0, to: 3 })
  expect(nextMove(lot, [3, 0])).toBeUndefined()
  // 同じ行の前方に横向きの車があり、脱出できない
  const blocked: Lot = { size: 5, cars: [car(2, 2, false), car(2, 2, false)] }
  expect(shortestMoves(blocked, [0, 3])).toBeUndefined()
  expect(nextMove(blocked, [0, 3])).toBeUndefined()
})

test.each(LEVELS)('%s:必ず脱出でき、難易度の基準を満たし、ヒントどおりで最短で脱出できる', async (level) => {
  const random = seeded(LEVELS.indexOf(level) + 1)
  const { size, cars: [minCars, maxCars], moves: [min, max] } = RULES[level]
  const seen = new Set<string>()
  for (let n = 0; n < 15; n++) {
    const puzzle = await createPuzzle(level, random)
    const { lot: made, positions: start } = puzzle
    expect(made.size).toBe(size)
    expect(made.cars.length).toBeGreaterThanOrEqual(minCars)
    expect(made.cars.length).toBeLessThanOrEqual(maxCars)
    expect(made.cars.map((c) => c.color === 'red')).toEqual(made.cars.map((_, i) => i === 0))
    expect(made.cars[0]).toMatchObject({ length: 2, vertical: false, flipped: false })
    // 独立した探索で、脱出できることと最短の移動回数を確かめる
    const shortest = shortestEscape(made, start)!
    expect(shortest).toBeGreaterThanOrEqual(min)
    expect(shortest).toBeLessThanOrEqual(max)
    let positions = start
    for (let left = shortest; left > 0; left--) {
      const { car: i, to } = nextMove(made, positions)!
      const [from, until] = rangeOf(made, positions, i)
      expect(to).toBeGreaterThanOrEqual(from)
      expect(to).toBeLessThanOrEqual(until)
      expect(isEscaped(made, positions)).toBe(false)
      positions = positions.with(i, to)
    }
    expect(isEscaped(made, positions)).toBe(true)
    seen.add(JSON.stringify([made.cars.map((c) => [c.line, c.length, c.vertical]), start]))
  }
  expect(seen.size).toBe(15)
}, 60_000)

test('難しくなるほど、車と必要な移動回数が増える', () => {
  expect(LEVELS.map((level) => RULES[level].size)).toEqual([5, 6, 6])
  for (const key of ['cars', 'moves'] as const) {
    const [easy, normal, hard] = LEVELS.map((level) => RULES[level][key])
    expect(easy[1]).toBeLessThan(normal[0])
    expect(normal[1]).toBeLessThan(hard[0])
  }
})
