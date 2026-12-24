import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import { GameSession } from '../../src/game/game-session.ts'
import { PlayTimer } from '../../src/game/play-timer.ts'
import { formatDuration } from '../../src/game/format-duration.ts'
import { recoverStash } from '../../src/storage/stash.ts'
import { Store } from '../../src/storage/store.ts'

let local: Map<string, string>
beforeEach(() => {
  local = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => local.get(k) ?? null,
    setItem: (k: string, v: string) => local.set(k, v),
    removeItem: (k: string) => local.delete(k),
  })
})

test('計測は動かしている間だけ、前回までの時間に続けて進む', () => {
  let now = 0
  const timer = new PlayTimer(1000, () => now)
  now = 100
  expect(timer.elapsed()).toBe(1000)
  timer.resume(); now = 400
  timer.resume(); now = 600
  expect(timer.elapsed()).toBe(1500)
  timer.pause(); now = 9000
  timer.pause()
  expect(timer.elapsed()).toBe(1500)
})

test.each([
  [0, '0秒'], [59_999, '59秒'], [65_000, '1分05秒'], [3_600_000, '1時間00分'], [90_060_000, '25時間01分'],
])('%iミリ秒は「%s」と表示する', (ms, text) => expect(formatDuration(ms)).toBe(text))

async function setup(name: string) {
  let now = 0
  const store = new Store(name)
  const saved = await store.start({ gameId: 'sudoku', puzzleId: 'p', formatVersion: 1, variant: 'v', initial: 0 })
  const timer = new PlayTimer(0, () => now)
  const errors: unknown[] = []
  const session = new GameSession<number>(store, saved, timer, (s) => s >= 3, (e) => errors.push(e))
  timer.resume()
  return { store, session, errors, advance: (ms: number) => { now += ms } }
}

test('続けて操作しても最後の状態と全時間が残る', async () => {
  const { store, session, advance } = await setup('s1')
  advance(10); void session.update(1)
  advance(10); await session.update(2)
  expect(await store.session('sudoku')).toMatchObject({ state: 2, playMs: 20 })
})

test('クリア後の操作は受け付けず、1回だけ数える', async () => {
  const { store, session } = await setup('s2')
  await session.update(3)
  await session.update(1)
  await session.flush()
  expect(session.cleared).toBe(true)
  expect(session.state).toBe(3)
  expect(session.result).toMatchObject({ status: 'saved', variantCount: 1 })
  expect((await store.record('sudoku')).count).toBe(1)
})

test('保存に失敗しても、次の保存で状態と時間とクリアを取り戻す', async () => {
  const { store, session, errors, advance } = await setup('s3')
  const real = store.save
  store.save = () => Promise.reject(new Error('容量不足'))
  advance(30); await session.update(3)
  expect(errors).toHaveLength(1)
  store.save = real
  await session.flush()
  expect(await store.session('sudoku')).toMatchObject({ state: 3, playMs: 30, cleared: true })
  expect((await store.record('sudoku')).count).toBe(1)
})

test('クリアの保存前に終了していたら、再開時に数え直す', async () => {
  const { store } = await setup('s4')
  await store.save('sudoku', 'p', { state: 3, playMs: 0, cleared: false })
  const saved = (await store.session<number>('sudoku'))!
  const session = new GameSession<number>(store, saved, new PlayTimer(), (s) => s >= 3, () => {})
  await session.flush()
  expect((await store.record('sudoku')).count).toBe(1)
})

test('保存が終わる前に閉じられても、控えから最後の状態・時間・クリアを取り戻す', async () => {
  const { store, session, advance } = await setup('s5')
  store.save = () => new Promise(() => {}) // 書き込みが終わらないまま閉じられた状態
  advance(40); void session.update(3)
  session.stash()
  const reopened = new Store('s5')
  await recoverStash(reopened, 'sudoku')
  await recoverStash(reopened, 'sudoku')
  expect(await reopened.session('sudoku')).toMatchObject({ state: 3, playMs: 40, cleared: true })
  expect(await reopened.record('sudoku')).toEqual({ count: 1, byVariant: { v: 1 }, playMs: 40 })
  expect(local.size).toBe(0)
})

test('控えた後に遊び続けて保存できたら、古い控えは残さない', async () => {
  const { store, session } = await setup('s6')
  await session.update(1)
  session.stash()
  await session.update(2)
  await recoverStash(store, 'sudoku')
  expect(await store.session('sudoku')).toMatchObject({ state: 2 })
})

test('前の問題の控えや壊れた控えは、今の問題に影響しない', async () => {
  const { store, session } = await setup('s7')
  await session.update(1)
  session.stash()
  await store.start({ gameId: 'sudoku', puzzleId: 'next', formatVersion: 1, variant: 'v', initial: 0 })
  await recoverStash(store, 'sudoku')
  expect(await store.session('sudoku')).toMatchObject({ puzzleId: 'next', state: 0 })
  local.set('himatsubushi:stash:sudoku', '{')
  await expect(recoverStash(store, 'sudoku')).resolves.toBeUndefined()
})
