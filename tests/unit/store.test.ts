import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Store } from '../../src/storage/store.ts'

let store: Store
let n = 0
beforeEach(async () => {
  store = new Store(`himatsubushi-test-${n++}`)
  await store.start({ gameId: 'sudoku', puzzleId: 'p1', formatVersion: 1, variant: '4x4-easy', initial: { a: 0 } })
})
afterEach(() => vi.restoreAllMocks())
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

test('再挑戦のクリアは数えず、プレイ時間だけを累計に加え、開き直しても再挑戦のまま', async () => {
  await save('p1', 9, 100, true)
  for (const id of ['r1', 'r2']) {
    await store.start({ gameId: 'sudoku', puzzleId: id, formatVersion: 1, variant: '4x4-easy', initial: { a: 0 }, replay: true })
    await save(id, 1, 30)
    store.close()
    store = new Store(store.name)
    expect(await store.session('sudoku')).toMatchObject({ puzzleId: id, replay: true, playMs: 30, cleared: false })
    expect(await save(id, 9, 50, true)).toEqual({ status: 'saved', playMs: 50, variantCount: 1 })
    expect(await save(id, 9, 50, true)).toMatchObject({ status: 'already-cleared', variantCount: 1 })
  }
  expect(await store.record('sudoku')).toEqual({ count: 1, byVariant: { '4x4-easy': 1 }, playMs: 200 })
  // 次の新しい問題は、また数える
  await store.start({ gameId: 'sudoku', puzzleId: 'p2', formatVersion: 1, variant: '4x4-easy', initial: { a: 0 } })
  expect(await save('p2', 9, 10, true)).toMatchObject({ variantCount: 2 })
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

test('累計の書き込みだけが失敗しても、途中経過だけがクリア済みになることはない', async () => {
  const put = IDBObjectStore.prototype.put
  const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    if (this.name === 'records') throw new Error('容量不足')
    return put.call(this, value, key)
  })
  await expect(save('p1', 9, 100, true)).rejects.toThrow('容量不足')
  spy.mockRestore()
  expect(await store.session('sudoku')).toMatchObject({ state: { a: 0 }, cleared: false })
  expect(await save('p1', 9, 100, true)).toMatchObject({ status: 'saved', variantCount: 1 })
})

test('保存先が無反応なら失敗として扱い、回復後の再試行で1回だけ数える', async () => {
  const quick = new Store(store.name, 50)
  const spy = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(() => ({}) as IDBRequest)
  const progress = { state: { a: 9 }, playMs: 10, cleared: true }
  await expect(quick.save('sudoku', 'p1', progress)).rejects.toThrow('応答')
  spy.mockRestore()
  expect(await quick.save('sudoku', 'p1', progress)).toMatchObject({ status: 'saved', variantCount: 1 })
  expect((await quick.record('sudoku')).count).toBe(1)
})

test('開く処理が無反応でも失敗として扱い、遅れて開いても古い内容を書き込まない', async () => {
  const quick = new Store(store.name, 50)
  const open = indexedDB.open.bind(indexedDB)
  const late: IDBOpenDBRequest[] = []
  const spy = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
    late.push({} as IDBOpenDBRequest)
    return late[0]
  })
  const input = { gameId: 'sudoku', puzzleId: 'late', formatVersion: 1, variant: 'v', initial: 0 } as const
  await expect(quick.start(input)).rejects.toThrow('応答')
  spy.mockRestore()
  const request = open(store.name)
  await new Promise((done) => { request.onsuccess = done })
  Object.assign(late[0], { result: request.result })
  late[0].onsuccess!(new Event('success'))
  await new Promise((done) => setTimeout(done, 20))
  expect(await quick.session('sudoku')).toMatchObject({ puzzleId: 'p1' })
})
