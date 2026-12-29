import { expect, test } from 'vitest'
import { createPuzzle } from '../../src/games/water/generator.ts'
import { addTube, advise, isCleared, movesOf, newGame, pour, undo, type WaterState } from '../../src/games/water/state.ts'
import { pourByRule } from './water-helpers.ts'
import { seeded } from './sudoku-helpers.ts'

const start = () => newGame([[1, 2, 2], [2, 1, 1, 2], [], [1]])

test('注ぐと1回と数え、不正な注水は受け付けず、元の状態は書き換えない', () => {
  const a = start()
  const b = pour(a, { from: 0, to: 2 })
  expect(b.tubes).toEqual([[1], [2, 1, 1, 2], [2, 2], [1]])
  expect([movesOf(a), movesOf(b)]).toEqual([0, 1])
  expect(a).toEqual(start())
  for (const [from, to] of [[0, 1], [0, 3], [2, 0], [0, 0], [0, 9], [-1, 0]]) expect(pour(a, { from, to })).toBe(a)
})

test('空の試験管は2本まで追加でき、移動回数には数えない', () => {
  let s = addTube(addTube(start()))
  expect(s.tubes).toHaveLength(6)
  expect(s.tubes.slice(4)).toEqual([[], []])
  expect(addTube(s)).toBe(s)
  expect(movesOf(s)).toBe(0)
  s = undo(s)
  expect(s.tubes).toHaveLength(5)
  expect(addTube(s).tubes).toHaveLength(6) // 取り消した分は、また追加できる
})

test('注水と試験管の追加を、何回でも最初まで元に戻せる', () => {
  const random = seeded(7)
  const states: WaterState[] = [newGame(createPuzzle('hard', random))]
  for (let n = 0; n < 500; n++) {
    const s = states.at(-1)!
    const at = () => Math.floor(random() * s.tubes.length)
    const next = random() < 0.02 ? addTube(s) : pour(s, { from: at(), to: at() })
    if (next !== s) states.push(next)
  }
  expect(states.length).toBeGreaterThan(15)
  let s = states.pop()!
  while (states.length) {
    s = undo(s)
    expect(s).toEqual(states.pop())
  }
  expect(undo(s)).toBe(s)
}, 60_000)

test('ヒントに従い続けると、途中で別の注ぎ方をしても必ずクリアできる', () => {
  const random = seeded(11)
  for (let n = 0; n < 20; n++) {
    let s = newGame(createPuzzle('hard', random))
    for (let step = 0; !isCleared(s); step++) {
      expect(step).toBeLessThan(200)
      const advice = advise(s)
      if (advice.kind === 'stuck') { s = undo(s); continue }
      pourByRule(s.tubes, advice)
      if (step % 7 === 3) {
        const other = pour(s, { from: Math.floor(random() * s.tubes.length), to: Math.floor(random() * s.tubes.length) })
        if (other !== s) { s = other; continue }
      }
      s = pour(s, advice)
    }
  }
}, 60_000)

test('行き詰まったら、戻す回数と追加する本数を案内し、そのとおりにすると続けられる', () => {
  // 最初は解ける。1回目の注水で解けなくなる配置を探す
  const random = seeded(3)
  let found = 0
  for (let n = 0; n < 400 && found < 10; n++) {
    let s = newGame(createPuzzle('normal', random))
    for (let step = 0; step < 40; step++) {
      s = pour(s, { from: Math.floor(random() * s.tubes.length), to: Math.floor(random() * s.tubes.length) })
    }
    const advice = advise(s)
    if (advice.kind !== 'stuck') continue
    found++
    expect(advice.undo).toBeGreaterThan(0)
    let back = s
    for (let i = 0; i < advice.undo; i++) {
      expect(advise(back).kind).toBe('stuck')
      back = undo(back)
    }
    expect(advise(back).kind).toBe('pour')
    if (advice.add) {
      let more = s
      for (let i = 0; i < advice.add; i++) more = addTube(more)
      expect(advise(more).kind).toBe('pour')
    }
  }
  expect(found).toBe(10)
}, 60_000)

test('すべての色がまとまったときだけクリアになり、保存・復元できる形になっている', () => {
  let s = newGame([[1, 1, 1], [2, 2, 2, 2], [1], []])
  expect(isCleared(s)).toBe(false)
  s = pour(s, { from: 2, to: 0 })
  expect(isCleared(s)).toBe(true)
  expect(isCleared(newGame([[1, 1], [1, 1], []]))).toBe(false)
  expect(JSON.parse(JSON.stringify(addTube(s)))).toEqual(addTube(s))
})
