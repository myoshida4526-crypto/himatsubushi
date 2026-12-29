import { expect, test } from 'vitest'
import { createPuzzle, LEVELS, RULES } from '../../src/games/water/generator.ts'
import { solve, usefulPours } from '../../src/games/water/solver.ts'
import { isComplete, move, pourable, type Tube } from '../../src/games/water/tubes.ts'
import { seeded } from './sudoku-helpers.ts'
import { countColors, pourByRule, solvableByRule, sortedByRule } from './water-helpers.ts'

test('空か同じ色の上にだけ、続いた同じ色を空き容量までまとめて注げる', () => {
  const tubes: Tube[] = [[1, 2, 2, 2], [3, 2], [], [2, 2, 1], [3, 3, 3, 3], [1, 1, 1, 2]]
  expect(pourable(tubes, { from: 0, to: 1 })).toBe(2) // 3段続くが、空きは2段
  expect(pourable(tubes, { from: 0, to: 2 })).toBe(3)
  expect(pourable(tubes, { from: 0, to: 3 })).toBe(0) // 違う色
  expect(pourable(tubes, { from: 1, to: 0 })).toBe(0) // いっぱい
  expect(pourable(tubes, { from: 1, to: 1 })).toBe(0)
  expect(pourable(tubes, { from: 2, to: 0 })).toBe(0) // 空からは注げない
  expect(pourable(tubes, { from: 4, to: 2 })).toBe(0) // 完成した試験管は動かさない
  expect(pourable(tubes, { from: 0, to: 9 })).toBe(0)
  expect(move(tubes, { from: 0, to: 1 }, 2).slice(0, 2)).toEqual([[1, 2], [3, 2, 2, 2]])
})

test('解けない配置を見分け、総当たりの結果と一致する', () => {
  expect(solve([[1, 2, 1, 2], [2, 1, 2, 1]])).toBe('dead')
  const random = seeded(4)
  let dead = 0
  for (let n = 0; n < 150; n++) {
    // 3色を試験管に配り、空きを1本だけにした配置
    const pool = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3].map((c) => [random(), c]).sort((a, b) => a[0] - b[0]).map(([, c]) => c)
    const tubes = [pool.slice(0, 4), pool.slice(4, 8), pool.slice(8), []]
    const solved = solve(tubes)
    expect(solved !== 'dead').toBe(solvableByRule(tubes))
    if (solved === 'dead') dead++
  }
  expect(dead).toBeGreaterThan(10)
  expect(dead).toBeLessThan(140)
})

test.each(LEVELS)('%s:色数と本数が仕様どおりで、必ずクリアでき、液体の量が変わらない', (level) => {
  const random = seeded(LEVELS.indexOf(level) + 1)
  const [min, max] = RULES[level].colors
  const seen = new Set<string>()
  const sizes = new Set<number>()
  for (let n = 0; n < 40; n++) {
    const start = createPuzzle(level, random)
    const colors = Object.keys(countColors(start)).length
    sizes.add(colors)
    expect(colors).toBeGreaterThanOrEqual(min)
    expect(colors).toBeLessThanOrEqual(max)
    expect(start).toHaveLength(colors + 2)
    expect(start.filter((tube) => tube.length === 0)).toHaveLength(2)
    expect(start.filter((tube) => tube.length === 4)).toHaveLength(colors)
    expect(start.some(isComplete)).toBe(false)
    const amounts = countColors(start)
    expect(new Set(Object.values(amounts))).toEqual(new Set([4]))
    const solution = solve(start)
    if (typeof solution === 'string') throw new Error(solution)
    let tubes: Tube[] = start
    for (const pour of solution.path) {
      const next = pourByRule(tubes, pour)
      expect(move(tubes, pour, pourable(tubes, pour))).toEqual(next)
      expect(countColors(next)).toEqual(amounts)
      tubes = next
    }
    expect(sortedByRule(tubes)).toBe(true)
    seen.add(JSON.stringify(start))
  }
  expect(seen.size).toBe(40)
  expect(sizes.size).toBe(max - min + 1)
}, 60_000)

test('難易度の基準は、仕様の色数で、難しいほど行き詰まりやすい', () => {
  expect(LEVELS.map((level) => RULES[level].colors)).toEqual([[3, 4], [5, 7], [8, 10]])
  const [easy, normal, hard] = LEVELS.map((level) => RULES[level].ease)
  expect(easy[0]).toBeGreaterThan(normal[0])
  expect(normal[0]).toBeGreaterThan(hard[0])
})

test('意味のある注ぎ方がないのは、行き詰まったときだけ', () => {
  expect(usefulPours([[1, 1], [], [2, 1, 1]]).length).toBeGreaterThan(0)
  expect(usefulPours([[1, 2, 1, 2], [2, 1, 2, 1]])).toEqual([])
})
