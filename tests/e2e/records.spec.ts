// プレイ記録、メダル・称号、バックアップ・復元・初期化を、公開版と同じアプリで確かめる。
import { readFile } from 'node:fs/promises'
import { chromium, expect, test, webkit, type Page } from '@playwright/test'
import { loadBank } from '../../scripts/quiz-bank-plugin.ts'
import { GAMES, type GameId } from '../../src/games.ts'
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
  test.skip(!bank.sampleGenres.includes('food'), '食べ物は正式な問題に入れ替わっている')
  await page.goto('./#/game/quiz')
  await button(page, '食べ物').click()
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
    await expect(page.getByText('バックアップを出力しました。')).toBeVisible()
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
  await expect(page.getByRole('alert')).toContainText('復元できませんでした。今の記録は変わっていません')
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

test('iPhoneでは共有画面で保存先を選び、やめたときは出力日時を変えない', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone', 'iPhone向けの動作')
  await page.addInitScript(() => {
    const w = window as unknown as { cancel: boolean; shared: string[] }
    w.shared = []
    navigator.canShare = () => true
    navigator.share = async (data) => {
      if (w.cancel) throw new DOMException('やめた', 'AbortError')
      w.shared.push(`${data!.files![0].name} ${await data!.files![0].text()}`)
    }
  })
  await page.goto('./#/settings')
  await page.evaluate(() => { (window as unknown as { cancel: boolean }).cancel = true })
  await button(page, 'バックアップを保存').click()
  await expect(button(page, 'バックアップを保存')).toBeEnabled()
  await expect(region(page, 'データ')).toContainText('まだありません')
  await page.evaluate(() => { (window as unknown as { cancel: boolean }).cancel = false })
  await button(page, 'バックアップを保存').click()
  await expect(page.getByText('バックアップを出力しました。')).toBeVisible()
  const [shared] = await page.evaluate(() => (window as unknown as { shared: string[] }).shared)
  expect(shared).toMatch(/^himatsubushi-backup-\d{8}-\d{4}\.json \{"app":"himatsubushi"/)
})

test('幅320pxと暗い画面でも、横にはみ出さず、確認画面のボタンまで見える', async ({ page }) => {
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
