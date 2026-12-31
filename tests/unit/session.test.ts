import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import { GameSession } from '../../src/game/game-session.ts'
import { PlayTimer } from '../../src/game/play-timer.ts'
import { formatDuration } from '../../src/game/format-duration.ts'
import { hasStashedClear, recoverStash } from '../../src/storage/stash.ts'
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
  const session = new GameSession<number>(store, saved, timer, (s) => s >= 3)
  timer.resume()
  return { store, session, advance: (ms: number) => { now += ms } }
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

const failing = () => Promise.reject(new Error('容量不足'))

test('クリアの保存に何度失敗しても状態を保ち、再試行で1回だけ数える', async () => {
  const { store, session, advance } = await setup('s3')
  const real = store.save
  store.save = failing
  advance(30); await session.update(3)
  await session.flush()
  expect(session).toMatchObject({ cleared: true, state: 3, failed: true, unsavedClear: true })
  expect((await store.record('sudoku')).count).toBe(0)
  store.save = real
  await session.flush()
  await session.flush()
  expect(session).toMatchObject({ failed: false, unsavedClear: false })
  expect(await store.session('sudoku')).toMatchObject({ state: 3, playMs: 30, cleared: true })
  expect(await store.record('sudoku')).toEqual({ count: 1, byVariant: { v: 1 }, playMs: 30 })
})

test('書き込めたのに失敗と報告された場合も、再試行で二重に数えない', async () => {
  const { store, session } = await setup('s8')
  const real = store.save
  store.save = async (...args) => { await real.apply(store, args); throw new Error('応答なし') }
  await session.update(3)
  expect(session.unsavedClear).toBe(true)
  store.save = real
  await session.flush()
  expect(session.unsavedClear).toBe(false)
  expect((await store.record('sudoku')).count).toBe(1)
})

test('クリアの保存に失敗したまま強制終了しても、次に開いたとき1回だけ数える', async () => {
  const { store, session } = await setup('s9')
  store.save = failing
  await session.update(3) // 閉じる合図(stash)は来ない
  expect(hasStashedClear('sudoku')).toBe(true)
  const reopened = new Store('s9')
  await recoverStash(reopened, 'sudoku')
  await recoverStash(reopened, 'sudoku')
  expect((await reopened.record('sudoku')).count).toBe(1)
  expect(hasStashedClear('sudoku')).toBe(false)
})

test('取り込みに失敗した控えは消さずに残す', async () => {
  const { store, session } = await setup('s10')
  const real = store.save
  store.save = failing
  await session.update(3)
  await expect(recoverStash(store, 'sudoku')).rejects.toThrow()
  expect(hasStashedClear('sudoku')).toBe(true)
  store.save = real
  await recoverStash(store, 'sudoku')
  expect((await store.record('sudoku')).count).toBe(1)
})

const unstarted = { gameId: 'sudoku', puzzleId: 'new', formatVersion: 1, variant: 'v', initial: 0, state: 0, playMs: 0, cleared: false } as const

test('問題の開始を保存できなくても、保存先が回復すればクリアを数える', async () => {
  const { store } = await setup('s11')
  const real = store.start
  store.start = failing
  const session = new GameSession<number>(store, unstarted, new PlayTimer(), (s) => s >= 3, false)
  await session.update(3)
  expect(session.unsavedClear).toBe(true)
  store.start = real
  await session.flush()
  await session.flush()
  expect(session.unsavedClear).toBe(false)
  expect((await store.record('sudoku')).count).toBe(1)
})

test('開始を保存できないまま閉じても、控えからクリアを数える', async () => {
  const { store } = await setup('s12')
  store.start = failing
  const session = new GameSession<number>(store, unstarted, new PlayTimer(), (s) => s >= 3, false)
  await session.update(3)
  const reopened = new Store('s12')
  await recoverStash(reopened, 'sudoku')
  await recoverStash(reopened, 'sudoku')
  expect(await reopened.session('sudoku')).toMatchObject({ puzzleId: 'new', cleared: true })
  expect((await reopened.record('sudoku')).count).toBe(1)
})

test('記録しないと了承したクリアは、後から数えない', async () => {
  const { store, session } = await setup('s13')
  const real = store.save
  store.save = failing
  await session.update(3)
  session.abandon()
  store.save = real
  await session.flush()
  await recoverStash(store, 'sudoku')
  expect(session.unsavedClear).toBe(false)
  expect((await store.record('sudoku')).count).toBe(0)
})

test('クリアの保存前に終了していたら、再開時に数え直す', async () => {
  const { store } = await setup('s4')
  await store.save('sudoku', 'p', { state: 3, playMs: 0, cleared: false })
  const saved = (await store.session<number>('sudoku'))!
  const session = new GameSession<number>(store, saved, new PlayTimer(), (s) => s >= 3)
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

/** 10以上を「正解を表示した」とみなす */
const REVEALED = 10
async function setupReveal(name: string) {
  let now = 0
  const store = new Store(name)
  const saved = await store.start({ gameId: 'sudoku', puzzleId: 'p', formatVersion: 1, variant: 'v', initial: 0 })
  const timer = new PlayTimer(0, () => now)
  const open = (from = saved) => new GameSession<number>(store, from, timer, (s) => s >= 3 && s < REVEALED, true, (s) => s >= REVEALED)
  timer.resume()
  return { store, open, session: open(), advance: (ms: number) => { now += ms } }
}

test('正解を表示すると終わるが、クリアにもメダルにも数えず、遊んだ時間だけ加える', async () => {
  const { store, session, advance } = await setupReveal('r1')
  let awards = 0
  store.onAward = () => { awards++ }
  advance(30)
  await session.update(REVEALED)
  expect(session).toMatchObject({ cleared: true, revealed: true, unsavedClear: false })
  await session.update(3)
  await session.flush()
  expect(session.state).toBe(REVEALED)
  expect(await store.session('sudoku')).toMatchObject({ state: REVEALED, cleared: true, revealed: true })
  expect(await store.record('sudoku')).toEqual({ count: 0, byVariant: {}, playMs: 30 })
  expect(await store.medals()).toEqual({})
  expect(awards).toBe(0)
})

test('正解の表示を保存できずに閉じても、次に開いたときクリアとして数えない', async () => {
  const { store, session } = await setupReveal('r2')
  const real = store.save
  store.save = failing
  await session.update(REVEALED)
  expect(session.unsavedClear).toBe(true)
  store.save = real
  await recoverStash(store, 'sudoku')
  await recoverStash(store, 'sudoku')
  expect(await store.session('sudoku')).toMatchObject({ cleared: true, revealed: true })
  expect((await store.record('sudoku')).count).toBe(0)
})

test('別の画面で正解を表示した問題は、もう一方の画面で解いてもクリアに数えない', async () => {
  const { store, session, open } = await setupReveal('r3')
  const other = open()
  await session.update(REVEALED)
  await other.update(3)
  expect(other.result).toMatchObject({ status: 'already-cleared', revealed: true })
  expect((await store.record('sudoku')).count).toBe(0)
})

test('クリアを数えた後に、別の画面で正解を表示しても、数は変わらない', async () => {
  const { store, session, open } = await setupReveal('r4')
  const other = open()
  await session.update(3)
  await other.update(REVEALED)
  expect((await store.record('sudoku')).count).toBe(1)
  expect(await store.session('sudoku')).not.toHaveProperty('revealed')
})
