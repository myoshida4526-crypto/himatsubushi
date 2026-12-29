import { expect, test } from 'vitest'
import { COLOR_COUNT } from '../../src/games/water/generator.ts'
import { COLORS } from '../../src/games/water/colors.ts'
import { layoutOf, LIFT, pouringAt, pourTime, totalTime, TUBE_WIDTH, type Layer, type Pouring } from '../../src/games/water/pouring.ts'

const amount = (layers: Layer[]) => layers.at(-1)?.top ?? 0
const [from, to] = [{ x: 40, y: 50 }, { x: 200, y: 260 }]
const pourings: Pouring[] = [
  { from: 0, to: 1, count: 1, color: 3, source: [1, 2, 3], target: [3] },
  { from: 0, to: 1, count: 2, color: 3, source: [1, 3, 3, 3], target: [2, 3] },
  { from: 0, to: 1, count: 4, color: 3, source: [3, 3, 3, 3], target: [] },
]

test.each(pourings)('$count段の注水は、持ち上げた位置から始まり、元の位置と正しい量で終わる', (p) => {
  for (const side of [1, -1] as const) {
    const first = pouringAt(p, from, to, side, 0)
    expect(first.source.x).toBeCloseTo(from.x)
    expect(first.source.y).toBeCloseTo(from.y - LIFT)
    expect(first.source.angle).toBeCloseTo(0)
    expect(amount(first.source.layers)).toBe(p.source.length)
    expect(amount(first.target.layers)).toBe(p.target.length)
    const end = pouringAt(p, from, to, side, totalTime(p.count))
    expect(end.source.x).toBeCloseTo(from.x)
    expect(end.source.y).toBeCloseTo(from.y)
    expect(end.source.angle).toBeCloseTo(0)
    expect(amount(end.source.layers)).toBeCloseTo(p.source.length - p.count)
    expect(amount(end.target.layers)).toBeCloseTo(p.target.length + p.count)
    expect(end.stream).toBeUndefined()
  }
})

test.each(pourings)('$count段の注水の途中で、液体が増えず、見た目が飛ばず、注ぎ口が注ぎ先の真上にある', (p) => {
  const total = p.source.length + p.target.length
  let last = pouringAt(p, from, to, 1, 0)
  for (let t = 1; t <= totalTime(p.count); t++) {
    const now = pouringAt(p, from, to, 1, t)
    const inTubes = amount(now.source.layers) + amount(now.target.layers)
    expect(inTubes).toBeLessThanOrEqual(total + 1e-9)
    if (!now.stream) expect(inTubes).toBeCloseTo(total)
    expect(amount(now.source.layers)).toBeLessThanOrEqual(amount(last.source.layers) + 1e-9)
    expect(amount(now.target.layers)).toBeGreaterThanOrEqual(amount(last.target.layers) - 1e-9)
    for (const key of ['x', 'y', 'angle'] as const) expect(Math.abs(now.source[key] - last.source[key])).toBeLessThan(4)
    if (now.stream) {
      const r = (now.source.angle * Math.PI) / 180
      expect(now.source.x + (TUBE_WIDTH / 2) * Math.cos(r)).toBeCloseTo(to.x)
    }
    last = now
  }
})

test('注水は1段なら1秒未満、4段でも1.1秒未満で終わる', () => {
  expect(totalTime(1)).toBeLessThan(1000)
  expect(totalTime(4)).toBeLessThan(1100)
  expect(pourTime(4)).toBeLessThan(totalTime(4))
})

test('5〜14本を2段に並べ、重ならず枠に収まる', () => {
  for (let count = 5; count <= 14; count++) {
    const { width, height, places, pitch } = layoutOf(count)
    expect(places).toHaveLength(count)
    expect(new Set(places.map(({ y }) => y)).size).toBe(2)
    for (const { x, y } of places) {
      expect(x - pitch / 2).toBeGreaterThanOrEqual(-1e-9)
      expect(x + pitch / 2).toBeLessThanOrEqual(width + 1e-9)
      expect(y).toBeLessThan(height)
    }
    expect(pitch).toBeGreaterThanOrEqual(TUBE_WIDTH + 12)
  }
})

test('出題に使う全色に、別々の名前と色がある', () => {
  expect(COLORS).toHaveLength(COLOR_COUNT)
  expect(new Set(COLORS.map(({ name }) => name)).size).toBe(COLOR_COUNT)
  expect(new Set(COLORS.map(({ fill }) => fill)).size).toBe(COLOR_COUNT)
})
