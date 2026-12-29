import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createPuzzle as createParking } from '../../src/games/parking/generator.ts'
import { newGame as newParking, slide } from '../../src/games/parking/state.ts'
import { rangeOf } from '../../src/games/parking/lot.ts'
import { answer, newQuiz, next } from '../../src/games/quiz/engine.ts'
import { createPuzzle as createSudoku } from '../../src/games/sudoku/generator.ts'
import { hint, newGame as newSudoku, toggleMemo } from '../../src/games/sudoku/state.ts'
import { createPuzzle as createWater } from '../../src/games/water/generator.ts'
import { addTube, newGame as newWater, pour } from '../../src/games/water/state.ts'
import { GAMES } from '../../src/games.ts'
import type { Bank } from '../../src/quiz/bank.ts'
import { createBackup, loadLastBackup, parseBackup, resetAll, restoreBackup, saveLastBackup, seal, type BackupData } from '../../src/storage/backup.ts'
import { loadSettings, saveSettings } from '../../src/storage/settings.ts'
import { writeStash } from '../../src/storage/stash.ts'
import { Store } from '../../src/storage/store.ts'

let n = 0
let store: Store
let local: Map<string, string>
const useDevice = () => {
  local = new Map([['other-app', 'x']])
  const storage = {
    getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => void local.set(k, v),
    removeItem: (k: string) => void local.delete(k), key: (i: number) => [...local.keys()][i] ?? null,
    get length() { return local.size },
  }
  vi.stubGlobal('localStorage', storage)
  store = new Store(`backup-${n++}`)
  return store
}
beforeEach(() => { useDevice() })
afterEach(() => vi.restoreAllMocks())

const bank: Bank = {
  sampleGenres: ['kanji'],
  questions: ['food-0001', 'food-0002', 'food-0003', 'kanji-9001', 'kanji-9002', 'food-0004', 'food-0005', 'food-0006', 'food-0007', 'food-0008'].map((id) => ({
    id, genre: id.startsWith('food') ? 'food' : 'kanji', question: id, choices: ['正', 'あ', 'い', 'う'], answer: '正', explanation: '',
  })),
}

/** 4ゲームとも、クリアの記録と途中の問題がある端末 */
async function play() {
  const begin = (gameId: (typeof GAMES)[number]['id'], puzzleId: string, variant: string, initial: unknown) =>
    store.start({ gameId, puzzleId, variant, initial, formatVersion: 1 })
  for (const [gameId, variant] of [['sudoku', '9-hard'], ['parking', 'easy'], ['water-sort', 'normal']] as const) {
    await begin(gameId, 'done', variant, 0)
    await store.save(gameId, 'done', { state: 1, playMs: 1234.5, cleared: true })
  }
  let sudoku = newSudoku(4, createSudoku(4, 'easy'))
  await begin('sudoku', 's', '4-easy', sudoku)
  const [a, b] = sudoku.values.flatMap((v, i) => (v ? [] : [i]))
  sudoku = toggleMemo(hint(sudoku, a), b, 2)
  await store.save('sudoku', 's', { state: sudoku, playMs: 500, cleared: false })

  let parking = newParking(await createParking('easy'))
  await begin('parking', 'p', 'easy', parking)
  const car = parking.lot.cars.findIndex((_, i) => { const [min, max] = rangeOf(parking.lot, parking.positions, i); return min < max })
  const [min, max] = rangeOf(parking.lot, parking.positions, car)
  parking = slide(parking, car, parking.positions[car] === min ? max : min)
  await store.save('parking', 'p', { state: parking, playMs: 600, cleared: false })

  let water = newWater(createWater('easy'))
  await begin('water-sort', 'w', 'easy', water)
  water = addTube(water)
  water = pour(water, { from: 0, to: water.tubes.length - 1 })
  await store.save('water-sort', 'w', { state: water, playMs: 700, cleared: false })

  let quiz = newQuiz(bank, 'mix', 10, {})
  await begin('quiz', 'q', 'mix:10', quiz)
  for (const pick of ['正', 'あ', undefined, '正', '正', '正']) {
    quiz = answer(quiz, bank, pick)
    await store.save('quiz', 'q', { state: quiz, playMs: 800, cleared: false })
    quiz = next(quiz, bank)
  }
  saveSettings({ sound: true, theme: 'dark' })
}
const contents = async (s = store) => ({
  records: await Promise.all(GAMES.map(({ id }) => s.record(id))), sessions: await Promise.all(GAMES.map(({ id }) => s.session(id))),
  medals: await s.medals(), settings: loadSettings(), lastBackup: loadLastBackup(),
})

test('別の端末で復元すると、累計・メダルと獲得日・出題履歴・4ゲームの途中経過・設定が同じになる', async () => {
  await play()
  const { text, createdAt } = await createBackup(store)
  saveLastBackup({ at: createdAt })
  const before = await contents()
  expect(before.sessions.every((s) => s && !s.cleared)).toBe(true)
  expect(before.medals.sudoku?.[1]).toBeDefined()
  useDevice()
  expect((await contents()).records[0].count).toBe(0)
  await restoreBackup(store, parseBackup(text))
  expect(await contents()).toEqual(before)
  expect(loadLastBackup()).toEqual({ at: createdAt })
  // 復元した問題の続きを遊んでも、二重に数えない
  const session = (await store.session('sudoku'))!
  await store.save('sudoku', 's', { state: session.state, playMs: session.playMs, cleared: true })
  await store.save('sudoku', 's', { state: session.state, playMs: session.playMs, cleared: true })
  expect((await store.record('sudoku')).count).toBe(2)
})

test('何も遊んでいない端末でも、出力と復元ができる', async () => {
  const { text } = await createBackup(store)
  await play()
  await restoreBackup(store, parseBackup(text))
  expect(await store.medals()).toEqual({})
  expect((await contents()).sessions).toEqual([undefined, undefined, undefined, undefined])
  expect(loadSettings()).toEqual({ sound: false, theme: undefined })
})

test('保存しそびれて控えに残っているクリアも、出力に含める', async () => {
  await play()
  const { state } = (await store.session('sudoku'))!
  writeStash('sudoku', { puzzleId: 's', progress: { state, playMs: 900, cleared: true } })
  const { data } = parseBackup((await createBackup(store)).text)
  expect(data.records.sudoku?.count).toBe(2)
})

test('復元の前の控えや、開いたままの別の画面が、復元した記録を書き換えない', async () => {
  const empty = (await createBackup(store)).text
  await play()
  const session = (await store.session('sudoku'))!
  writeStash('sudoku', { puzzleId: 's', progress: { state: session.state, playMs: 900, cleared: true }, unstarted: session })
  await restoreBackup(store, parseBackup(empty))
  expect(local.has('himatsubushi:stash:sudoku')).toBe(false)
  expect(await store.save('sudoku', 's', { state: 1, playMs: 1, cleared: true })).toEqual({ status: 'stale' })
  expect((await store.record('sudoku')).count).toBe(0)
})

test('改行の変換・整形・BOMが加わっても読める', async () => {
  await play()
  const { text } = await createBackup(store)
  expect(parseBackup('\uFEFF' + JSON.stringify(JSON.parse(text), null, 2).replaceAll('\n', '\r\n'))).toEqual(parseBackup(text))
})

test('個人情報や、この端末を特定できる項目を含まない', async () => {
  await play()
  const file = JSON.parse((await createBackup(store)).text)
  expect(Object.keys(file).sort()).toEqual(['app', 'checksum', 'createdAt', 'data', 'formatVersion'])
  expect(Object.keys(file.data).sort()).toEqual(['medals', 'records', 'sessions', 'settings'])
})

const damage: [string, (text: string) => string][] = [
  ['空のファイル', () => ''], ['文章', () => 'こんにちは'], ['画像のような内容', () => '\u0089PNG\r\n\u0000'],
  ['途中で切れたファイル', (t) => t.slice(0, t.length / 2)], ['別のJSON', () => '{"a":1}'], ['配列', () => '[]'], ['null', () => 'null'],
  ['別のアプリ', (t) => t.replace('"himatsubushi"', '"other"')],
  ['クリア数を書き換えたファイル', (t) => t.replace(/"count":\d+/, '"count":999')],
  ['1文字だけ化けたファイル', (t) => t.replace('"playMs"', '"playMx"')],
]
test.each(damage)('%sは受け付けず、今の記録を変えない', async (_, change) => {
  await play()
  const before = await contents()
  const { text } = await createBackup(store)
  expect(change(text)).not.toBe(text)
  expect(() => parseBackup(change(text))).toThrow(/バックアップ/)
  expect(await contents()).toEqual(before)
})

test('新しい版の形式は、更新を促して受け付けない', async () => {
  const file = JSON.parse((await createBackup(store)).text)
  expect(() => parseBackup(JSON.stringify({ ...file, formatVersion: 2 }))).toThrow('更新')
})

test('照合用の値が正しくても、どの項目が1つ壊れていても受け付けない', { timeout: 60_000 }, async () => {
  await play()
  const { data, createdAt } = parseBackup((await createBackup(store)).text)
  // 無指定が正しい意味を持つ項目
  const optional = /quiz\.(state|initial)\.length$|\.picked$/
  const paths: string[][] = []
  const walk = (value: unknown, path: string[]) => {
    if (typeof value === 'object' && value) for (const [k, v] of Object.entries(value)) { paths.push([...path, k]); walk(v, [...path, k]) }
  }
  walk(data, [])
  expect(paths.length).toBeGreaterThan(300)
  const missed: string[] = []
  for (const path of paths) {
    if (optional.test(path.join('.'))) continue
    for (const bad of [null, 'x', -1, 1e9, {}]) {
      const copy = structuredClone(data) as unknown as Record<string, unknown>
      let at = copy
      for (const key of path.slice(0, -1)) at = at[key] as Record<string, unknown>
      const last = path.at(-1)!
      // 文字列の項目に別の文字列、時間や時刻に大きな数、空でよい項目に空を入れても、壊れてはいない
      if (typeof at[last] === 'string' && bad === 'x' && /puzzleId$/.test(last)) continue
      if (bad === 1e9 && last === 'shown') continue
      // 見本問題に答えていない記録とは区別できない(正式な成績には影響しない)
      if (JSON.stringify(bad) === '{}' && path.length === 5 && path[3] === 'samples') continue
      if (bad === 1e9 && /^(playMs|at)$/.test(last) && !/state|initial/.test(path.at(-2)!)) continue
      if (typeof bad === 'object' && bad && ['records', 'sessions', 'medals'].includes(path[0]) && path.length === 1) continue
      if (typeof bad === 'object' && bad && path[0] === 'medals' && path.length === 2) continue
      at[last] = bad
      try { parseBackup(seal(copy as unknown as BackupData, createdAt)); missed.push(`${path.join('.')}=${JSON.stringify(bad)}`) } catch { /* 期待どおり */ }
    }
  }
  expect(missed).toEqual([])
})

test.each(['records', 'sessions'])('%s の書き込みが途中で失敗したら、復元前の記録がすべて残る', async (name) => {
  await play()
  const { text } = await createBackup(store)
  await store.start({ gameId: 'sudoku', puzzleId: 'later', formatVersion: 1, variant: '6-easy', initial: 0 })
  await store.save('sudoku', 'later', { state: 1, playMs: 10, cleared: true })
  saveSettings({ sound: false, theme: 'light' })
  const before = await contents()
  const put = IDBObjectStore.prototype.put
  let count = 0
  const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    if (this.name === name && ++count === 3) throw new DOMException('容量不足', 'QuotaExceededError')
    return put.call(this, value, key)
  })
  await expect(restoreBackup(store, parseBackup(text))).rejects.toThrow('今の記録と設定は変わっていません')
  spy.mockRestore()
  expect(count).toBe(3)
  expect(await contents()).toEqual(before)
})

test('初期化すると全記録・設定・控えが消え、同じ場所にある他のアプリの内容は残る', async () => {
  await play()
  saveLastBackup({ at: 1 })
  writeStash('quiz', { puzzleId: 'q', progress: { state: 0, playMs: 0, cleared: false } })
  await resetAll(store)
  const none = { count: 0, byVariant: {}, playMs: 0 }
  expect(await contents()).toEqual({
    records: [none, none, none, { ...none, quiz: { answered: {}, history: {}, samples: { correct: {}, answered: {}, history: {}, playMs: 0 } } }],
    sessions: [undefined, undefined, undefined, undefined],
    medals: {}, settings: { sound: false, theme: undefined }, lastBackup: undefined,
  })
  expect([...local.keys()]).toEqual(['other-app'])
})

test('初期化に失敗したら、記録も設定も残る', async () => {
  await play()
  const before = await contents()
  const spy = vi.spyOn(IDBObjectStore.prototype, 'clear').mockImplementation(() => { throw new Error('失敗') })
  await expect(resetAll(store)).rejects.toThrow('今の記録と設定は変わっていません')
  spy.mockRestore()
  expect(await contents()).toEqual(before)
})
