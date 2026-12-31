// プレイ記録、メダル・称号、バックアップ・復元・初期化を、公開版と同じアプリで確かめる。
import { readFile } from 'node:fs/promises'
import { chromium, expect, test, webkit, type Page } from '@playwright/test'
import { loadBank } from '../../scripts/quiz-bank-plugin.ts'
import { GAMES, type GameId } from '../../src/games.ts'
import { GENRES } from '../../src/quiz/validate.ts'
import { GOALS, type Medals } from '../../src/medals/medals.ts'
import { seal, type BackupData } from '../../src/storage/backup.ts'
import type { GameRecord } from '../../src/storage/store.ts'
import { read } from './harness.ts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const celebration = (page: Page) => page.locator('.celebration-card')
const dialog = (page: Page) => page.getByRole('dialog')
const today = () => { const d = new Date(); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}` }

const VARIANT: Record<GameId, string> = { sudoku: '4-easy', parking: 'easy', 'water-sort': 'easy', quiz: 'food' }
const noSamples = { correct: {}, answered: {}, history: {}, playMs: 0 }
function backupOf(counts: Partial<Record<GameId, number>>, settings: BackupData['settings'] = { sound: false, theme: undefined }) {
  const records: BackupData['records'] = {}
  const medals: Medals = {}
  for (const [id, count] of Object.entries(counts) as [GameId, number][]) {
    records[id] = { count, byVariant: { [VARIANT[id]]: count }, playMs: 61_000 } as GameRecord
    if (id === 'quiz') records[id]!.quiz = { answered: { food: count }, history: { 'food-0001': { shown: count, last: 'correct', at: 1 } }, samples: noSamples }
    medals[id] = Object.fromEntries(GOALS.filter((g) => g <= count).map((g) => [g, { at: Date.UTC(2026, 0, 15, 3) }]))
  }
  return seal({ records, sessions: {}, medals, settings }, Date.UTC(2026, 1, 1, 3))
}
const choose = (page: Page, content: string | Buffer, name = 'backup.json') =>
  page.locator('input[type=file]').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(content) })
async function restore(page: Page, content: string | Buffer) {
  await page.goto('./#/settings')
  await choose(page, content)
  await dialog(page).getByRole('button', { name: '復元する' }).click()
  await expect(page.getByText('復元しました。')).toBeVisible()
}
async function startSudoku(page: Page) {
  await page.goto('./#/game/sudoku')
  await button(page, '4×4 やさしい').click()
  await expect(page.locator('[data-cell]')).toHaveCount(16)
}
/** ヒントだけでクリアする */
async function solveWithHints(page: Page) {
  for (let i = 0; i < 16 && !(await region(page, 'クリア').count()); i++) {
    await page.locator('[data-cell]').nth(i).click()
    if (await button(page, 'ヒント').isEnabled()) await button(page, 'ヒント').click()
  }
  await expect(region(page, 'クリア')).toBeVisible()
}
/** 保存先を選ぶ画面は自動操作できないため、ダウンロードの動作を確かめるときは外す */
const withoutPicker = () => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker }
const everything = async (page: Page) => ({
  records: await Promise.all(GAMES.map(({ id }) => read<GameRecord>(page, 'records', id))),
  sessions: await Promise.all(GAMES.map(({ id }) => read(page, 'sessions', id))),
  medals: await read(page, 'records', 'medals'),
  settings: await page.evaluate(() => localStorage.getItem('himatsubushi:settings')),
})
/** 画面を離れたときのプレイ時間の保存が終わってから、内容を控える */
async function settled(page: Page) {
  let last = await everything(page)
  await expect(async () => {
    await page.waitForTimeout(300)
    const now = await everything(page)
    const same = JSON.stringify(now) === JSON.stringify(last)
    last = now
    expect(same).toBe(true)
  }).toPass()
  return last
}

test('ヒントだけでクリアしてもメダルを獲得し、短い表示の間も次へ進め、獲得日と難易度別の記録が残る', async ({ page }) => {
  await startSudoku(page)
  await solveWithHints(page)
  await expect(celebration(page)).toContainText('メダルを獲得!')
  await expect(celebration(page)).toContainText('数独')
  await expect(celebration(page)).toContainText('初クリア')
  // 表示の間も、操作を妨げない
  await button(page, '次の問題').click()
  await expect(region(page, 'クリア')).toHaveCount(0)
  await expect(celebration(page)).toHaveCount(0, { timeout: 8000 })
  await solveWithHints(page)
  await page.waitForTimeout(2200)
  await expect(celebration(page)).toHaveCount(0)

  await page.goto('./#/records')
  const card = region(page, '数独')
  await expect(card).toContainText(/累計クリア数\s*2回/)
  await expect(card.getByRole('row', { name: /^4×4/ })).toHaveText(/4×4\s*2回\s*0回\s*0回/)
  await expect(card.getByRole('row', { name: /^9×9/ })).toHaveText(/9×9\s*0回\s*0回\s*0回/)
  await expect(region(page, 'メダル・称号')).toContainText('1 / 44枚')
  await page.getByRole('link', { name: 'メダル・称号を見る' }).click()
  const medal = () => region(page, '数独のメダル').getByRole('listitem').first()
  await expect(medal().locator('span, small')).toHaveText(['初クリア', today()])
  await page.reload()
  await expect(medal().locator('span, small')).toHaveText(['初クリア', today()])
  await expect(page.locator('.medals .owned')).toHaveCount(1)
  await expect(page.locator('.medals li')).toHaveCount(44)
})

test('メダルがなかった版の記録は変わらず、到達済みのメダルが付く', async ({ page }) => {
  await page.goto('./#/settings')
  await expect(region(page, 'データ')).toBeVisible()
  const old = { count: 52, byVariant: { easy: 40, hard: 12 }, playMs: 987_654 }
  await page.goto('./#/records')
  await expect(region(page, '数独')).toBeVisible()
  await page.evaluate(async (old) => {
    const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('himatsubushi'); r.onsuccess = () => ok(r.result) })
    const tx = db.transaction('records', 'readwrite')
    tx.objectStore('records').put(old, 'parking')
    await new Promise((ok) => { tx.oncomplete = ok })
    db.close()
  }, old)
  await page.goto('./#/medals')
  const medals = region(page, '駐車場脱出パズルのメダル')
  await expect(medals.locator('.owned')).toHaveCount(4)
  await expect(medals.getByRole('listitem').nth(3)).toHaveText(`50問クリア${today()} 以前`)
  await expect(celebration(page)).toHaveCount(0)
  expect(await read(page, 'records', 'parking')).toEqual(old)
  await page.goto('./#/records')
  await expect(region(page, '駐車場脱出パズル').getByRole('row').last()).toHaveText(/40回\s*0回\s*12回/)
})

test('4部門目の1,000問で、ダイヤモンド・部門の称号・総合称号を示し、獲得日を残す', async ({ page }) => {
  await restore(page, backupOf({ sudoku: 999, parking: 1000, 'water-sort': 1000, quiz: 1000 }))
  await page.goto('./#/medals')
  await expect(page.locator('.medals .owned')).toHaveCount(43)
  await expect(page.locator('.titles .owned')).toHaveCount(3)
  await startSudoku(page)
  await solveWithHints(page)
  for (const text of ['メダルと称号を獲得!', '1,000問クリア', 'ひまつぶし数独マスター', 'ひまつぶしパズルマスター']) await expect(celebration(page)).toContainText(text)
  await page.goto('./#/medals')
  await expect(page.locator('.medals .owned')).toHaveCount(44)
  await expect(page.locator('.titles .owned')).toHaveCount(5)
  await expect(page.locator('.titles li').last()).toContainText(`獲得日 ${today()}`)
  await expect(page.locator('.titles li').nth(1)).toContainText('獲得日 2026/1/15')
  await page.goto('./#/records')
  await expect(region(page, 'メダル・称号')).toContainText('ひまつぶしパズルマスター')
})

test('見本問題に正解しても、メダルは付かない', async ({ page }) => {
  const bank = loadBank()
  // 正式な問題に入れ替わったジャンルを避け、見本が残っているジャンルで確かめる
  const genre = GENRES.find(({ id }) => bank.sampleGenres.includes(id))
  test.skip(!genre, 'すべて正式な問題に入れ替わっている')
  await page.goto('./#/game/quiz')
  await button(page, genre!.name).click()
  await button(page, '10問').click()
  const id = await page.locator('[data-question]').getAttribute('data-question')
  const { answer } = bank.questions.find((q) => q.id === id)!
  await page.locator('.quiz-choices button').filter({ has: page.getByText(answer, { exact: true }) }).click()
  await expect(page.locator('.quiz-result')).toContainText('正解!')
  await page.waitForTimeout(800)
  await expect(celebration(page)).toHaveCount(0)
  await page.goto('./#/medals')
  await expect(region(page, 'クイズのメダル')).toContainText('0 / 11枚')
})

for (const [from, to, names] of [[chromium, webkit, 'Android相当からiPhone相当'], [webkit, chromium, 'iPhone相当からAndroid相当']] as const) {
  test(`${names}へ、記録・4ゲームの途中の問題・設定を移せる`, async ({ baseURL }, info) => {
    test.skip(info.project.name !== 'pc', '2種類のブラウザを使うため、1回だけ行う')
    test.setTimeout(90_000)
    const [a, b] = await Promise.all([from.launch(), to.launch()])
    const source = await a.newContext({ baseURL, acceptDownloads: true })
    const page = await source.newPage()
    await page.addInitScript(withoutPicker)
    await restore(page, backupOf({ sudoku: 9, parking: 30, 'water-sort': 1, quiz: 5 }))
    await page.getByText('ダーク', { exact: true }).click()
    await startSudoku(page)
    await solveWithHints(page)
    await button(page, '次の問題').click()
    await page.locator('[data-cell]:not(.given)').first().click()
    await button(page, 'ヒント').click()
    for (const [hash, first] of [['parking', 'やさしい'], ['water-sort', 'やさしい'], ['quiz', '10問']]) {
      await page.goto(`./#/game/${hash}`)
      await button(page, first).click()
      await expect.poll(async () => (await read<{ cleared: boolean } | undefined>(page, 'sessions', hash))?.cleared).toBe(false)
    }
    await page.goto('./#/settings')
    // 通信がなくても出力できる
    await source.setOffline(true)
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'バックアップを保存').click()])
    expect(download.suggestedFilename()).toMatch(/^himatsubushi-backup-\d{8}-\d{4}\.json$/)
    // 保存できたと利用者が確かめるまで、成功とは示さない
    await expect(page.getByText('ダウンロードを始めました。保存できたかどうかは、アプリからは確認できません。')).toBeVisible()
    await expect(region(page, 'データ')).toContainText(/最終バックアップ\s*2026\/2\/1 /)
    await button(page, '保存できた').click()
    await expect(region(page, 'データ')).toContainText(download.suggestedFilename())
    await expect(region(page, 'データ')).toContainText(new RegExp(`最終バックアップ\\s*${today()} \\d\\d:\\d\\d`))
    const file = await readFile(await download.path())
    const before = await settled(page)
    expect(before.records[0].count).toBe(10)
    expect(before.sessions.every(Boolean)).toBe(true)

    const other = await (await b.newContext({ baseURL })).newPage()
    await other.goto('./#/settings')
    await choose(other, file)
    await expect(dialog(other)).toContainText('数独 0 → 10回')
    await dialog(other).getByRole('button', { name: '復元する' }).click()
    await expect(other.getByText('復元しました。')).toBeVisible()
    // 設定は、その場で画面に反映される
    await expect(other.getByRole('radio', { name: 'ダーク' })).toBeChecked()
    expect(await other.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
    expect(await everything(other)).toEqual(before)
    await other.goto('./#/game/sudoku')
    await button(other, '続きから(4×4 やさしい)').click()
    await expect(other.locator('.hinted')).toHaveCount(1)
    await solveWithHints(other)
    expect((await read<GameRecord>(other, 'records', 'sudoku')).count).toBe(11)
    for (const [hash, name] of [['parking', '続きから(やさしい)'], ['water-sort', '続きから(やさしい)'], ['quiz', '続きから(ジャンル混合 10問)']]) {
      await other.goto(`./#/game/${hash}`)
      await button(other, name).click()
      await expect(button(other, name)).toHaveCount(0)
    }
    await other.goto('./#/medals')
    await expect(region(other, '数独のメダル').locator('.owned')).toHaveCount(2)
    await Promise.all([a.close(), b.close()])
  })
}

test('復元は確認してから行い、やめたときや不正なファイルでは何も変わらない', async ({ page }) => {
  await restore(page, backupOf({ sudoku: 35, quiz: 12 }, { sound: true, theme: 'light' }))
  const before = await settled(page)
  const good = backupOf({ parking: 3 })
  await choose(page, good)
  await expect(dialog(page)).toContainText('元には戻せません')
  await expect(dialog(page)).toContainText('数独 35 → 0回')
  await expect(dialog(page)).toContainText('駐車場脱出パズル 0 → 3回')
  await dialog(page).getByRole('button', { name: 'やめる' }).click()
  expect(await everything(page)).toEqual(before)
  for (const [bad, message] of [
    ['', '壊れています'], ['写真ではない文章', '壊れています'], ['{"name":"別のアプリ"}', 'バックアップではありません'], [good.slice(0, 200), '壊れています'],
    [good.replace('"count":3', '"count":900'), '壊れています'], [good.replace('"formatVersion":1', '"formatVersion":9'), 'アプリを更新してから'],
    [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255, 254]), '壊れています'],
  ] as const) {
    await choose(page, bad)
    await expect(page.getByRole('alert')).toContainText(message)
    await expect(page.getByRole('alert')).toContainText('今の記録は変わっていません')
    await expect(dialog(page)).toHaveCount(0)
  }
  expect(await everything(page)).toEqual(before)
  await page.reload()
  await page.goto('./#/records')
  await expect(region(page, '数独')).toContainText(/累計クリア数\s*35回/)
})

test('復元や初期化の途中で保存に失敗しても、元の記録がすべて残り、回復後にやり直せる', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    let count = 0
    IDBObjectStore.prototype.put = function (...args) {
      if (sessionStorage.getItem('broken') && ++count >= 2) throw new DOMException('容量不足', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await restore(page, backupOf({ sudoku: 35, quiz: 12 }))
  const before = await settled(page)
  await page.evaluate(() => sessionStorage.setItem('broken', '1'))
  await choose(page, backupOf({ parking: 3, 'water-sort': 4 }))
  await dialog(page).getByRole('button', { name: '復元する' }).click()
  await expect(page.getByRole('alert')).toContainText('復元できませんでした。今の記録と設定は変わっていません')
  expect(await everything(page)).toEqual(before)
  await page.evaluate(() => sessionStorage.removeItem('broken'))
  await restore(page, backupOf({ parking: 3, 'water-sort': 4 }))
  expect((await read<GameRecord>(page, 'records', 'parking')).count).toBe(3)
  expect(await read(page, 'records', 'sudoku')).toBeUndefined()
})

test('初期化は確認してから行い、記録・途中の問題・メダル・設定が消え、また遊べる', async ({ page }) => {
  await restore(page, backupOf({ sudoku: 35, quiz: 12 }, { sound: true, theme: 'dark' }))
  await startSudoku(page)
  await page.goto('./#/settings')
  await page.evaluate(() => localStorage.setItem('other-app', '1'))
  const before = await settled(page)
  await button(page, 'データをすべて消す').click()
  await expect(dialog(page)).toContainText('元には戻せません')
  await dialog(page).getByRole('button', { name: 'やめる' }).click()
  expect(await everything(page)).toEqual(before)
  await button(page, 'データをすべて消す').click()
  await dialog(page).getByRole('button', { name: 'すべて消す' }).click()
  await expect(page.getByText('すべての記録を消しました。')).toBeVisible()
  await expect(region(page, 'データ')).toContainText('まだありません')
  await expect(page.getByRole('switch', { name: '効果音' })).not.toBeChecked()
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['other-app'])
  await page.goto('./#/medals')
  await expect(page.locator('.medals li')).toHaveCount(44)
  await expect(page.locator('.medals .owned')).toHaveCount(0)
  await page.goto('./#/game/sudoku')
  await expect(button(page, '4×4 やさしい')).toBeVisible()
  await expect(page.getByRole('button', { name: /続きから/ })).toHaveCount(0)
  await startSudoku(page)
  await solveWithHints(page)
  expect((await read<GameRecord>(page, 'records', 'sudoku')).count).toBe(1)
})

test('iPhoneでは共有画面に渡し、保存できたと確かめるまでは成功とせず、探し方を示す', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone', 'iPhone向けの動作')
  await page.addInitScript(() => {
    const w = window as unknown as { how: string; shared: string[] }
    w.shared = []
    navigator.canShare = () => true
    navigator.share = async (data) => {
      if (w.how) throw new DOMException('共有できない', w.how)
      w.shared.push(`${data!.files![0].name} ${await data!.files![0].text()}`)
    }
  })
  const how = (name: string) => page.evaluate((name) => { (window as unknown as { how: string }).how = name }, name)
  const data = region(page, 'データ')
  await page.goto('./#/settings')
  await expect(data).toContainText('「“ファイル”に保存」を選ぶと、保存先のフォルダーを選べます')
  await how('AbortError')
  await button(page, 'バックアップを保存').click()
  await expect(page.getByText('保存をやめました。バックアップは保存されていません。')).toBeVisible()
  await expect(data).toContainText('まだありません')
  await how('')
  await button(page, 'バックアップを保存').click()
  await expect(page.getByText('共有画面にファイルを渡しました。保存できたかどうかは、アプリからは確認できません。')).toBeVisible()
  const [shared] = await page.evaluate(() => (window as unknown as { shared: string[] }).shared)
  expect(shared).toMatch(/^himatsubushi-backup-\d{8}-\d{4}\.json \{"app":"himatsubushi"/)
  const check = page.getByRole('group', { name: '保存の確認' })
  await expect(check).toContainText(shared.split(' ')[0])
  await expect(check).toContainText('保存先は、iPhone・iPadの制約でアプリからは確認できません')
  await expect(check).toContainText('「ファイル」アプリの検索欄に himatsubushi と入力')
  await button(page, 'できていない').click()
  await expect(page.getByRole('alert')).toContainText('保存できていません')
  await expect(data).toContainText('まだありません')
  await button(page, 'バックアップを保存').click()
  await button(page, '保存できた').click()
  await expect(data).toContainText(new RegExp(`最終バックアップ\\s*${today()}`))
  await expect(data).toContainText('共有画面で選んだ場所')
  // 共有画面を開けないときは、別の方法を選べる
  await how('NotAllowedError')
  await button(page, 'バックアップを保存').click()
  await expect(page.getByRole('alert')).toContainText('共有画面を開けませんでした')
  await expect(button(page, 'ダウンロードとして保存')).toBeVisible()
})

/** 保存先を選ぶ画面の代わり。実際のファイル操作の仕組み(ブラウザ内の領域)に、利用者が変えた名前で書く */
function fakePicker() {
  const w = window as unknown as { how: string; suggested: string; showSaveFilePicker: unknown }
  w.showSaveFilePicker = async (options: { suggestedName: string }) => {
    w.suggested = options.suggestedName
    if (w.how === 'cancel') throw new DOMException('やめた', 'AbortError')
    if (w.how === 'blocked') throw new DOMException('開けない', 'SecurityError')
    const handle = await (await navigator.storage.getDirectory()).getFileHandle('わたしの控え.json', { create: true })
    if (w.how === 'write') Object.defineProperty(handle, 'createWritable', { value: async () => { throw new DOMException('書けない', 'NoModificationAllowedError') } })
    if (w.how === 'broken') Object.defineProperty(handle, 'getFile', { value: async () => new File(['{"app"'], 'x') })
    return handle
  }
}

test('保存先を選べる端末では、選んだファイルを確かめてから成功とし、実際のファイル名と探し方を示す', async ({ page }, info) => {
  test.skip(info.project.name === 'iphone', '保存先を選ぶ画面がないブラウザ')
  await page.addInitScript(fakePicker)
  await restore(page, backupOf({ sudoku: 7 }))
  const how = (name: string) => page.evaluate((name) => { (window as unknown as { how: string }).how = name }, name)
  const data = region(page, 'データ')
  await expect(data).toContainText('押すと、保存先を選ぶ画面が開きます')
  const restored = /最終バックアップ\s*2026\/2\/1 /
  for (const [name, role, message] of [
    ['cancel', 'status', '保存をやめました。バックアップは保存されていません。'], ['blocked', 'alert', '保存先を選ぶ画面を開けませんでした'],
    ['write', 'alert', '選んだ場所に正しく保存できませんでした'], ['broken', 'alert', '選んだ場所に正しく保存できませんでした'],
  ] as const) {
    await how(name)
    await button(page, 'バックアップを保存').click()
    await expect(page.getByRole(role).filter({ hasText: message })).toBeVisible()
    await expect(page.getByText('バックアップを保存しました。')).toHaveCount(0)
    await expect(data).toContainText(restored)
    await expect(data).not.toContainText('ファイル名')
  }
  // うまくいかないときは、ダウンロードも選べる
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'ダウンロードとして保存').click()])
  expect(await readFile(await download.path(), 'utf8')).toContain('"app":"himatsubushi"')
  await expect(page.getByRole('group', { name: '保存の確認' })).toContainText(info.project.name === 'android' ? '「Files」(または「ファイル」)アプリ' : 'ダウンロード一覧')

  await how('')
  await button(page, 'バックアップを保存').click()
  await expect(page.getByRole('status').filter({ hasText: 'バックアップを保存しました。' })).toContainText(/ファイル名:わたしの控え\.json\s*保存先:保存画面で選んだ場所/)
  await expect(button(page, 'ダウンロードとして保存')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { suggested: string }).suggested)).toMatch(/^himatsubushi-backup-\d{8}-\d{4}\.json$/)
  for (const again of [false, true]) {
    if (again) await page.reload()
    await expect(data).toContainText(new RegExp(`最終バックアップ\\s*${today()}`))
    await expect(data).toContainText(/ファイル名\s*わたしの控え\.json/)
    await expect(data).toContainText(/保存先\s*保存画面で選んだ場所/)
  }
  await page.getByText('ファイルの探し方').click()
  await expect(data).toContainText('フォルダーの名前は、ブラウザの制約でアプリからは確認できません')
  const saved = await page.evaluate(async () => (await (await (await navigator.storage.getDirectory()).getFileHandle('わたしの控え.json')).getFile()).text())
  await restore(page, saved)
  expect((await read<GameRecord>(page, 'records', 'sudoku')).count).toBe(7)
})

test('設定の保存先が故障しているときは、復元も初期化も成功と示さず、記録も設定も変えない', async ({ page }) => {
  await page.addInitScript(() => {
    const methods = Storage.prototype as unknown as Record<string, (...args: string[]) => void>
    for (const name of ['setItem', 'removeItem']) {
      const real = methods[name]
      methods[name] = function (this: Storage, ...args: string[]) {
        if (this === localStorage && sessionStorage.getItem('broken')) throw new DOMException('故障', 'QuotaExceededError')
        return real.apply(this, args)
      }
    }
  })
  await restore(page, backupOf({ sudoku: 35 }, { sound: true, theme: 'dark' }))
  const before = await settled(page)
  const broken = (on: boolean) => page.evaluate((on) => { sessionStorage.setItem('broken', on ? '1' : '') }, on)
  await broken(true)
  await choose(page, backupOf({ parking: 3 }))
  await dialog(page).getByRole('button', { name: '復元する' }).click()
  await expect(page.getByRole('alert')).toContainText('復元できませんでした。今の記録と設定は変わっていません')
  await expect(page.getByText('復元しました。')).toHaveCount(0)
  await button(page, 'データをすべて消す').click()
  await dialog(page).getByRole('button', { name: 'すべて消す' }).click()
  await expect(page.getByRole('alert')).toContainText('初期化できませんでした。今の記録と設定は変わっていません')
  await expect(page.getByText('すべての記録を消しました。')).toHaveCount(0)
  await expect(page.getByRole('radio', { name: 'ダーク' })).toBeChecked()
  expect(await everything(page)).toEqual(before)
  await broken(false)
  await restore(page, backupOf({ parking: 3 }))
  expect((await read<GameRecord>(page, 'records', 'parking')).count).toBe(3)
})

for (const action of ['復元', '初期化']) {
  test(`${action}の後、別のタブに残った途中の問題は記録を変えず、選び直せば続きから遊べる`, async ({ page, context }) => {
    await startSudoku(page)
    const mine = backupOf({ sudoku: 20 }, { sound: false, theme: 'dark' })
    // 途中の問題も入ったファイルを作る
    const session = await read(page, 'sessions')
    const file = JSON.parse(mine)
    file.data.sessions.sudoku = session
    const text = seal(file.data, file.createdAt)

    const other = await context.newPage()
    await other.goto('./#/settings')
    if (action === '復元') await restore(other, text)
    else {
      await button(other, 'データをすべて消す').click()
      await dialog(other).getByRole('button', { name: 'すべて消す' }).click()
      await expect(other.getByText('すべての記録を消しました。')).toBeVisible()
    }
    const after = await everything(other)
    // 利用者と同じように、操作するタブを前に出す(実際のブラウザは、裏のタブの描画を止める)
    await page.bringToFront()
    await solveWithHints(page)
    await expect(page.getByRole('alert')).toContainText('別の画面でデータの復元か初期化が行われたため、この問題は記録されません')
    await expect(celebration(page)).toHaveCount(0)
    expect(await everything(other)).toEqual(after)
    // 次へ進もうとしても、復元した途中の問題を置き換えない
    await button(page, '次の問題').click()
    await expect(button(page, '4×4 やさしい')).toBeVisible()
    await expect(button(page, '続きから(4×4 やさしい)')).toHaveCount(action === '復元' ? 1 : 0)
    expect(await everything(other)).toEqual(after)
    if (action === '復元') await button(page, '続きから(4×4 やさしい)').click()
    else await button(page, '4×4 やさしい').click()
    await expect(page.locator('[data-cell]')).toHaveCount(16)
    await solveWithHints(page)
    await expect.poll(async () => (await read<GameRecord>(other, 'records', 'sudoku')).count).toBe(action === '復元' ? 21 : 1)
  })
}

test('幅320pxと暗い画面でも、横にはみ出さず、確認画面のボタンまで見える', async ({ page }) => {
  await page.addInitScript(withoutPicker)
  await page.addInitScript(() => { navigator.canShare = () => false })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 320, height: 568 })
  const full = backupOf({ sudoku: 1234, parking: 1234, 'water-sort': 1234, quiz: 1234 })
  await page.goto('./#/settings')
  await choose(page, full)
  await expect(dialog(page)).toBeVisible()
  // 文字の幅が広い書体でも収まるか
  for (const font of ['', 'Verdana, "DejaVu Sans"']) {
    await page.evaluate((font) => { document.documentElement.style.fontFamily = font }, font)
    const box = (await dialog(page).boundingBox())!
    expect(box.height).toBeLessThan(568)
    await expect(dialog(page).getByRole('button', { name: '復元する' })).toBeInViewport({ ratio: 1 })
  }
  await dialog(page).getByRole('button', { name: '復元する' }).click()
  await expect(page.getByText('復元しました。')).toBeVisible()
  await button(page, 'バックアップを保存').click()
  await expect(page.getByRole('group', { name: '保存の確認' })).toBeVisible()
  for (const [hash, ready] of [['settings', '.danger'], ['records', '.level-table'], ['medals', '.titles .owned']]) {
    await page.goto(`./#/${hash}`)
    await expect(page.locator(ready).first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    // 中身が枠からはみ出していない
    expect(await page.locator('.card').evaluateAll((cards) => cards.filter((card) => {
      const right = card.getBoundingClientRect().right
      return [...card.querySelectorAll('*')].some((e) => !e.closest('svg') && e.getBoundingClientRect().right > right)
    }).length)).toBe(0)
    const heights = await page.locator('a, button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(48)
  }
})
