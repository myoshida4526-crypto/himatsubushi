// 復元・初期化の異常系。localStorageとIndexedDBの失敗を人工的に起こし、実際のコードで確かめる。
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { GameSession } from '../../src/game/game-session.ts'
import { PlayTimer } from '../../src/game/play-timer.ts'
import { GAMES } from '../../src/games.ts'
import { createPuzzle } from '../../src/games/sudoku/generator.ts'
import { hint, newGame } from '../../src/games/sudoku/state.ts'
import { createBackup, loadLastBackup, parseBackup, resetAll, restoreBackup, saveLastBackup, type Backup } from '../../src/storage/backup.ts'
import { loadSettings, saveSettings } from '../../src/storage/settings.ts'
import { recoverStash, writeStash } from '../../src/storage/stash.ts'
import { Store } from '../../src/storage/store.ts'

const SETTINGS = 'himatsubushi:settings'
const LAST = 'himatsubushi:last-backup'
const STASH = 'himatsubushi:stash:quiz'
type Op = 'getItem' | 'setItem' | 'removeItem' | 'key'
let local: Map<string, string>
/** 例外を投げるか、'ignore' なら何もせずに成功したふりをする */
let fault: ((op: Op, key: string) => boolean | 'ignore') | undefined
let n = 0
let store: Store

beforeEach(async () => {
  local = new Map([['other-app', 'x']])
  fault = undefined
  const guard = <T>(op: Op, key: string, run: () => T): T | undefined => {
    const result = fault?.(op, key)
    if (result === 'ignore') return undefined
    if (result) throw new DOMException(`${op}の失敗`, 'QuotaExceededError')
    return run()
  }
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => guard('getItem', k, () => local.get(k) ?? null),
    setItem: (k: string, v: string) => guard('setItem', k, () => { local.set(k, v) }),
    removeItem: (k: string) => guard('removeItem', k, () => { local.delete(k) }),
    key: (i: number) => guard('key', '', () => [...local.keys()][i] ?? null),
    get length() { return local.size },
  })
  store = new Store(`replace-${n++}`)
})
afterEach(() => vi.restoreAllMocks())

const contents = async () => ({
  records: await Promise.all(GAMES.map(({ id }) => store.record(id))),
  sessions: await Promise.all(GAMES.map(({ id }) => store.session(id))),
  medals: await store.medals(),
})
const puzzle = newGame(4, createPuzzle(4, 'easy'))
const input = (puzzleId: string) => ({ gameId: 'sudoku', puzzleId, formatVersion: 1, variant: '4-easy', initial: puzzle }) as const

/** 復元元のファイルと、その後に遊んで変わった今の記録を用意する */
async function prepare(): Promise<Backup> {
  await store.start(input('old'))
  saveSettings({ sound: true, theme: 'dark' })
  const backup = parseBackup((await createBackup(store)).text)
  await store.save('sudoku', 'old', { state: puzzle, playMs: 50, cleared: true })
  await store.start(input('now'))
  saveSettings({ sound: false, theme: 'light' })
  saveLastBackup({ at: 123, file: { name: 'a.json', by: 'picker' } })
  writeStash('quiz', { puzzleId: 'q', progress: { state: 0, playMs: 0, cleared: false } })
  return backup
}
const actions: [string, (b: Backup) => Promise<unknown>][] = [
  ['復元', (b) => restoreBackup(store, b)], ['初期化', () => resetAll(store)],
]

for (const [name, act] of actions) {
  const write: Op = name === '復元' ? 'setItem' : 'removeItem'
  const cases: [string, (op: Op, key: string) => boolean | 'ignore'][] = [
    ['設定の書き換えに失敗', (op, k) => op === write && k === SETTINGS],
    ['設定の書き換えが、失敗を知らせずに無視される', (op, k) => op === write && k === SETTINGS && 'ignore'],
    ['最終バックアップ日時の書き換えに失敗', (op, k) => op === write && k === LAST],
    ['書き換えがすべて失敗', (op) => op === write],
    ['読み取りも含めてすべて失敗', () => true],
  ]
  test.each(cases)(`${name}:%sしたら失敗とし、記録も設定も元のまま残る`, async (_, broken) => {
    const backup = await prepare()
    const [before, localBefore] = [await contents(), new Map(local)]
    let first = true
    // 巻き戻しは成功する一時的な失敗と、続く失敗の両方を含む
    fault = (op, key) => { const f = broken(op, key); if (f && _.startsWith('最終')) { if (!first) return false; first = false } return f }
    await expect(act(backup)).rejects.toThrow('今の記録と設定は変わっていません')
    fault = undefined
    expect(await contents()).toEqual(before)
    expect(local).toEqual(localBefore)
    // 障害がなくなれば、やり直せる
    await act(backup)
    expect((await store.record('sudoku')).count).toBe(0)
    expect(loadSettings()).toEqual(name === '復元' ? { sound: true, theme: 'dark' } : { sound: false, theme: undefined })
    expect(loadLastBackup()).toEqual(name === '復元' ? { at: backup.createdAt } : undefined)
    expect(local.has(STASH)).toBe(false)
  })

  test(`${name}:記録の書き換えに失敗したら、先に書き換えた設定も元に戻す`, async () => {
    const backup = await prepare()
    const [before, localBefore] = [await contents(), new Map(local)]
    const put = IDBObjectStore.prototype.put
    for (const at of ['put', 'commit']) {
      const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
        if (at === 'put') throw new DOMException('容量不足', 'QuotaExceededError')
        const request = put.call(this, value, key)
        // 設定を書き換えた後、確定する前に取り消される
        const tx = this.transaction
        const poll = () => { if (local.get(SETTINGS) !== localBefore.get(SETTINGS)) { try { tx.abort() } catch { /* 済み */ } } }
        for (let i = 0; i < 20; i++) request.addEventListener('success', () => { let p = Promise.resolve(); for (let j = 0; j < 50; j++) p = p.then(poll) })
        return request
      })
      await expect(act(backup)).rejects.toThrow('今の記録と設定は変わっていません')
      spy.mockRestore()
      expect(await contents()).toEqual(before)
      expect(local).toEqual(localBefore)
    }
  })

  test(`${name}:設定を元に戻すことにも失敗したら、設定が変わったおそれを伝え、記録は残す`, async () => {
    const backup = await prepare()
    const before = await contents()
    let changed = false
    fault = (op, key) => {
      if (op !== 'setItem' && op !== 'removeItem') return false
      if (key === SETTINGS && !changed) { changed = true; return false }
      return true
    }
    await expect(act(backup)).rejects.toThrow(/記録は変わっていません.*設定/)
    fault = undefined
    expect(await contents()).toEqual(before)
  })

  test(`${name}:古い控えを消せなかったら、完全な成功とは示さず、控えは後から取り込まれない`, async () => {
    const backup = await prepare()
    writeStash('sudoku', { puzzleId: 'late', epoch: 0, progress: { state: puzzle, playMs: 9, cleared: true }, unstarted: { ...input('late'), state: puzzle, playMs: 0, cleared: false } })
    fault = (op, key) => op === 'removeItem' && key.includes(':stash:')
    expect(await act(backup)).toEqual({ leftover: true })
    fault = undefined
    const after = await contents()
    await recoverStash(store, 'sudoku')
    expect(await contents()).toEqual(after)
  })
}

test('問題がなければ、残ったものはないと返す', async () => {
  expect(await restoreBackup(store, await prepare())).toEqual({ leftover: false })
  expect(await resetAll(store)).toEqual({ leftover: false })
  expect([...local.keys()]).toEqual(['other-app'])
})

// ---- 別のタブに残っている古い途中経過 ----

const open = async (tab: Store, puzzleId: string, started = true) => {
  const saved = started ? (await tab.session<typeof puzzle>('sudoku'))! : { ...input(puzzleId), state: puzzle, playMs: 0, cleared: false }
  await tab.session('sudoku')
  return new GameSession(tab, saved, new PlayTimer(), (s) => s.values.every(Boolean), started)
}
const solved = () => puzzle.values.reduce((s, v, i) => (v ? s : hint(s, i)), puzzle)

for (const [name, act] of actions) {
  test.each([['保存', 'flush'], ['クリア', 'clear'], ['控えの取り込み', 'stash']])(
    `${name}の後、別のタブに残った同じ問題の%sで、記録が書き換わらない`, async (_, how) => {
      const backup = await prepare()
      await restoreBackup(store, backup) // 今の問題を、ファイルと同じIDにする
      const tab = new Store(store.name)
      const game = await open(tab, 'old')
      await act(backup)
      const after = await contents()
      if (how === 'stash') { game.state = solved(); game.cleared = true; game.stash(); await recoverStash(store, 'sudoku') }
      else await game.update(how === 'clear' ? solved() : hint(puzzle, puzzle.values.indexOf(0)))
      expect(await contents()).toEqual(after)
      expect(local.has('himatsubushi:stash:sudoku')).toBe(false)
      if (how !== 'stash') expect(game.result).toEqual({ status: 'stale', replaced: true })
      tab.close()
    })

  test(`${name}の後、別のタブに残った「まだ開始を保存できていない問題」が、途中の問題を置き換えない`, async () => {
    const backup = await prepare()
    const tab = new Store(store.name)
    const game = await open(tab, 'unstarted', false)
    await act(backup)
    const after = await contents()
    game.stash()
    await recoverStash(store, 'sudoku')
    expect(await contents()).toEqual(after)
    await game.update(solved())
    expect(await contents()).toEqual(after)
    expect(await tab.replacedSince(game.epoch)).toBe(true)
    // 開き直せば、普通に遊べる
    const again = await open(tab, 'fresh', false)
    await again.update(solved())
    expect((await store.record('sudoku')).count).toBe(1)
    tab.close()
  })
}

test.each([['確定していたことを確かめられたら成功とする', false], ['確かめることもできなければ、成功とも失敗とも言わない', true]])(
  '確定の知らせが届かないとき、%s', async (_, unreadable) => {
    const backup = await prepare()
    const slow = new Store(store.name, 80)
    const begin = IDBDatabase.prototype.transaction
    let writes = 0
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (this: IDBDatabase, names, mode) {
      if (writes && unreadable) throw new Error('読めない')
      const tx = begin.call(this, names, mode)
      if (mode === 'readwrite' && !writes++) Object.defineProperty(tx, 'oncomplete', { set() { /* 知らせない */ }, get: () => null })
      return tx
    })
    const result = restoreBackup(slow, backup)
    if (unreadable) await expect(result).rejects.toThrow('確かめられませんでした')
    else expect(await result).toEqual({ leftover: false })
    vi.restoreAllMocks()
    expect((await store.session('sudoku'))?.puzzleId).toBe('old')
    expect(loadSettings()).toEqual({ sound: true, theme: 'dark' })
    slow.close()
  })

test('この修正より前の版が残した控えは、復元していなければこれまでどおり取り込む', async () => {
  await store.start(input('p'))
  local.set('himatsubushi:stash:sudoku', JSON.stringify({ puzzleId: 'p', progress: { state: solved(), playMs: 5, cleared: true } }))
  await recoverStash(store, 'sudoku')
  expect((await store.record('sudoku')).count).toBe(1)
})

test('保存先を一度も読めないまま遊んだ問題の控えも、回復後に取り込む', async () => {
  await resetAll(store)
  const game = new GameSession(new Store(store.name), { ...input('blind'), state: puzzle, playMs: 0, cleared: false }, new PlayTimer(), (s) => s.values.every(Boolean), false)
  expect(game.epoch).toBe(null)
  game.state = solved(); game.cleared = true
  game.stash()
  await recoverStash(store, 'sudoku')
  expect((await store.record('sudoku')).count).toBe(1)
})
