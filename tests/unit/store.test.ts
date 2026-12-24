import 'fake-indexeddb/auto'
import { beforeEach, expect, test } from 'vitest'
import { Store } from '../../src/storage/store.ts'

let store: Store
let n = 0
beforeEach(async () => {
  store = new Store(`himatsubushi-test-${n++}`)
  await store.start({ gameId: 'sudoku', puzzleId: 'p1', formatVersion: 1, variant: '4x4-easy', initial: { a: 0 } })
})
const save = (puzzleId: string, a: number, playMs: number, cleared = false) =>
  store.save('sudoku', puzzleId, { state: { a }, playMs, cleared })

test('始めた問題と途中経過を、開き直しても読み出せる', async () => {
  expect(await save('p1', 5, 1000)).toMatchObject({ status: 'saved' })
  store.close()
  const reopened = new Store(store.name)
  expect(await reopened.session('sudoku')).toMatchObject({
    puzzleId: 'p1', formatVersion: 1, variant: '4x4-easy', initial: { a: 0 }, state: { a: 5 }, playMs: 1000, cleared: false,
  })
})

test('途中までのプレイ時間も累計に含め、クリア数は増やさない', async () => {
  await save('p1', 1, 1000)
  await save('p1', 2, 1500)
  await save('p1', 2, 1500)
  expect(await store.record('sudoku')).toEqual({ count: 0, byVariant: {}, playMs: 1500 })
})

test('クリアは難易度別とあわせて1回だけ数える', async () => {
  expect(await save('p1', 9, 100, true)).toEqual({ status: 'saved', playMs: 100, variantCount: 1 })
  expect(await save('p1', 9, 100, true)).toEqual({ status: 'already-cleared', playMs: 100, variantCount: 1 })
  expect(await store.record('sudoku')).toEqual({ count: 1, byVariant: { '4x4-easy': 1 }, playMs: 100 })
})

test('同時にクリアが届いても1回だけ数える', async () => {
  const other = new Store(store.name)
  await Promise.all([
    save('p1', 9, 0, true),
    other.save('sudoku', 'p1', { state: { a: 9 }, playMs: 0, cleared: true }),
  ])
  expect((await store.record('sudoku')).count).toBe(1)
})

test('別の問題が始まった後に届いた古い保存は無視する', async () => {
  await store.start({ gameId: 'sudoku', puzzleId: 'p2', formatVersion: 1, variant: '9x9-hard', initial: { a: 0 } })
  expect(await save('p1', 9, 700, true)).toEqual({ status: 'stale' })
  expect(await store.session('sudoku')).toMatchObject({ puzzleId: 'p2', state: { a: 0 } })
  expect(await store.record('sudoku')).toEqual({ count: 0, byVariant: {}, playMs: 0 })
})

test('ゲームごとの途中経過と記録は互いに影響しない', async () => {
  await store.start({ gameId: 'parking', puzzleId: 'q', formatVersion: 1, variant: 'easy', initial: 0 })
  await store.save('parking', 'q', { state: 1, playMs: 10, cleared: true })
  expect((await store.record('sudoku')).count).toBe(0)
  expect(await store.session('sudoku')).toMatchObject({ puzzleId: 'p1' })
})
