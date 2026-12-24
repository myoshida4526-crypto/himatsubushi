import { expect, test } from 'vitest'
import type { Car } from '../../src/games/parking/lot.ts'
import { isCleared, movesOf, newGame, shortestFromStart, slide, undo, type ParkingState } from '../../src/games/parking/state.ts'

const car = (line: number, length: number, vertical: boolean): Car =>
  ({ line, length, vertical, kind: 'sedan', color: 'blue', flipped: false })
const start = () => newGame({ lot: { size: 5, cars: [car(2, 2, false), car(3, 2, true)] }, positions: [0, 1] })

test('動かすと1回と数え、元の状態は書き換えない', () => {
  const a = start()
  const b = slide(a, 1, 3)
  expect(b.positions).toEqual([0, 3])
  expect([movesOf(a), movesOf(b)]).toEqual([0, 1])
  expect(a.positions).toEqual([0, 1])
})

test('動かない操作と、他の車や壁を越える操作は受け付けない', () => {
  const s = start()
  expect(slide(s, 0, 0)).toBe(s)
  expect(slide(s, 0, 2)).toBe(s) // 縦の車に重なる
  expect(slide(s, 0, 3)).toBe(s) // 縦の車を飛び越える
  expect(slide(s, 1, 4)).toBe(s) // 壁の外
  expect(slide(s, 1, -1)).toBe(s)
  expect(slide(s, 1, 0.5)).toBe(s)
})

test('何回でも、最初の状態まで元に戻せ、移動回数も戻る', () => {
  const states: ParkingState[] = [start()]
  for (let n = 0; n < 200; n++) states.push(slide(states.at(-1)!, 1, n % 2 ? 1 : 0))
  let s = states.pop()!
  expect(movesOf(s)).toBe(200)
  while (states.length) {
    s = undo(s)
    expect(s).toEqual(states.pop())
  }
  expect(undo(s)).toBe(s)
})

test('赤い車が出口に着いたときだけクリアになる', () => {
  let s = slide(start(), 1, 0)
  expect(isCleared(s)).toBe(false)
  s = slide(s, 0, 2)
  expect(isCleared(s)).toBe(false)
  expect(isCleared(slide(s, 0, 3))).toBe(true)
})

test('最短手数は、動かした後やクリア後でも、初期配置から数える', () => {
  let s = start()
  expect(shortestFromStart(s)).toBe(2)
  for (const [car, to] of [[1, 3], [0, 1], [1, 2], [1, 3], [0, 3]]) {
    s = slide(s, car, to)
    expect(shortestFromStart(s)).toBe(2)
  }
  expect(isCleared(s)).toBe(true)
  expect(movesOf(s)).toBeGreaterThan(2)
})

test('途中経過はそのまま保存・復元できる形になっている', () => {
  const s = slide(start(), 1, 0)
  expect(JSON.parse(JSON.stringify(s))).toEqual(s)
})
