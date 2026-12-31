// 公開版と同じアプリでウォーターソートパズルを遊ぶ。問題と途中経過は、端末内に保存された内容から読み取る。
import { chromium, expect, test, type Page } from '@playwright/test'
import { solve as solvePath, usefulPours } from '../../src/games/water/solver.ts'
import type { WaterState } from '../../src/games/water/state.ts'
import type { Pour, Tube } from '../../src/games/water/tubes.ts'
import { countColors, pourByRule, sortedByRule } from '../unit/water-helpers.ts'
import { read, totals } from './harness.ts'

type Saved = { state: WaterState; puzzleId: string; playMs: number }
const open = (page: Page) => page.goto('./#/game/water-sort')
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const tube = (page: Page, index: number) => page.locator(`[data-tube="${index}"]`)
const cleared = (page: Page) => page.getByRole('region', { name: 'クリア' })
const moves = (page: Page) => page.locator('.water-moves strong')
const guide = (page: Page) => page.getByRole('status')
const saved = (page: Page) => read<Saved | undefined>(page, 'sessions', 'water-sort')
const stateOf = async (page: Page) => (await saved(page))!.state
const waitTubes = (page: Page, tubes: readonly Tube[]) =>
  expect.poll(async () => (await saved(page))?.state.tubes).toEqual(tubes)

async function start(page: Page, level: string) {
  // 選択画面が出るまで待つ。アプリより先に保存領域を開くと、空のまま作ってしまう。
  await expect(button(page, level)).toBeVisible()
  const before = (await saved(page))?.puzzleId
  await button(page, level).click()
  await expect(tube(page, 0)).toBeVisible()
  await expect.poll(async () => (await saved(page))?.puzzleId ?? before).not.toBe(before)
  return stateOf(page)
}
async function pour(page: Page, { from, to }: Pour) {
  await tube(page, from).click()
  await tube(page, to).click()
}
const pathOf = (tubes: readonly Tube[]) => {
  const solution = solvePath(tubes)
  if (typeof solution === 'string') throw new Error(`解けない配置: ${solution}`)
  return solution.path
}
/** 注ぐ動きを待たずに、続けて最後まで注ぐ */
async function solve(page: Page, tubes: readonly Tube[]) {
  const path = pathOf(tubes)
  for (const step of path) await pour(page, step)
  await expect(cleared(page)).toBeVisible()
  return path.length
}
/** 無作為に注ぎ、解けない配置になるまでの手順を探す */
function findDeadEnd(start: readonly Tube[]) {
  for (let n = 0; n < 5000; n++) {
    let tubes = start
    const path: Pour[] = []
    for (let pours = usefulPours(tubes); pours.length && !sortedByRule(tubes); pours = usefulPours(tubes)) {
      const next = pours[Math.floor(Math.random() * pours.length)]
      path.push(next)
      tubes = pourByRule(tubes, next)
      if (solvePath(tubes) === 'dead') return { path, tubes }
    }
  }
}

for (const [level, id, min, max] of [['やさしい', 'easy', 3, 4], ['ふつう', 'normal', 5, 7], ['むずかしい', 'hard', 8, 10]] as const) {
  test(`${level}をタップで仕分け、移動回数・時間・累計を示して続けて遊べる`, async ({ page }) => {
    test.setTimeout(60_000)
    await open(page)
    const { tubes } = await start(page, level)
    const colors = Object.values(countColors(tubes))
    expect(colors.length).toBeGreaterThanOrEqual(min)
    expect(colors.length).toBeLessThanOrEqual(max)
    await expect(page.locator('[data-tube]')).toHaveCount(colors.length + 2)
    const count = await solve(page, tubes)
    await expect(cleared(page)).toContainText(new RegExp(`移動回数\\s*${count}回`))
    await expect(cleared(page)).toContainText(/プレイ時間\s*\d+秒/)
    await expect(cleared(page)).toContainText(new RegExp(`累計クリア数\\(${level}\\)\\s*1回`))
    await expect(cleared(page)).not.toContainText('最短')
    await expect(cleared(page).locator('.stack > *')).toHaveText(['次の問題', '問題選択に戻る', 'ホームに戻る'])
    const after = (await saved(page))!
    expect(countColors(after.state.tubes)).toEqual(countColors(tubes))
    // クリアの演出を待たずに次へ進める
    await button(page, '次の問題').click()
    await expect(cleared(page)).toHaveCount(0)
    await expect.poll(async () => (await saved(page))!.puzzleId).not.toBe(after.puzzleId)
    await expect(moves(page)).toHaveText('0')
    expect(await totals(page, 'water-sort')).toEqual({ count: 1, byVariant: { [id]: 1 } })
  })
}

test('ヒントに従うだけで、むずかしいもクリアでき、補助機能を使っても同じ1回として数える', async ({ page }) => {
  test.setTimeout(90_000)
  await open(page)
  const { tubes } = await start(page, 'むずかしい')
  await button(page, /試験管を追加/).click()
  await pour(page, pathOf(tubes)[0])
  await expect(moves(page)).toHaveText('1')
  await button(page, '元に戻す').click()
  for (let n = 0; n < 80; n++) {
    await button(page, 'ヒント').click()
    await expect(guide(page)).toContainText('点線の試験管へ')
    const from = page.locator('[data-tube][aria-label*="ここから"]')
    const to = page.locator('[data-tube][aria-label*="ここへ"]')
    await expect(from).toHaveCount(1)
    await expect(to).toHaveCount(1)
    const pair = { from: Number(await from.getAttribute('data-tube')), to: Number(await to.getAttribute('data-tube')) }
    await pour(page, pair)
    if (await cleared(page).isVisible()) break
    await expect(moves(page)).toHaveText(String(n + 1))
  }
  await expect(cleared(page)).toContainText(/累計クリア数.*1回/)
  expect(await totals(page, 'water-sort')).toEqual({ count: 1, byVariant: { hard: 1 } })
})

test('違う色の上やいっぱいの試験管には注げず、選び直しと選択の取り消しができる', async ({ page }) => {
  await open(page)
  const { tubes } = await start(page, 'ふつう')
  const empty = tubes.findIndex((t) => !t.length)
  await tube(page, empty).click()
  await expect(guide(page)).toContainText('先に、液体が入った試験管')
  await tube(page, 0).click()
  await expect(tube(page, 0)).toHaveAttribute('aria-pressed', 'true')
  await tube(page, 0).click()
  await expect(tube(page, 0)).toHaveAttribute('aria-pressed', 'false')
  await pour(page, { from: 0, to: 1 }) // 1はいっぱいで注げず、選択だけが移る
  await expect(tube(page, 1)).toHaveAttribute('aria-pressed', 'true')
  await expect(guide(page)).toContainText('そこへは注げません')
  await expect(moves(page)).toHaveText('0')
  await tube(page, empty).click()
  await expect(moves(page)).toHaveText('1')
  await waitTubes(page, pourByRule(tubes, { from: 1, to: empty }))
  // 別の色を、その上へは注げない
  const other = tubes.findIndex((t, i) => i !== 1 && t.length && t.at(-1) !== tubes[1].at(-1))
  await pour(page, { from: other, to: empty })
  await expect(moves(page)).toHaveText('1')
  await waitTubes(page, pourByRule(tubes, { from: 1, to: empty }))
})

test('注ぐ動きの途中で連打しても、液体の量と回数が合い、不具合が起きない', async ({ page }) => {
  const failures: string[] = []
  page.on('pageerror', (e) => failures.push(e.message))
  await open(page)
  const { tubes } = await start(page, 'むずかしい')
  // 画面を1コマも待たずに、試験管と補助のボタンを300回無作為に押す
  await page.evaluate(() => {
    for (let n = 0; n < 300; n++) {
      const all = [...document.querySelectorAll<HTMLElement>('[data-tube], .water-tools button')]
      all[Math.floor(Math.random() * all.length)].click()
    }
  })
  await page.evaluate(async () => {
    for (let n = 0; n < 200; n++) {
      const all = [...document.querySelectorAll<HTMLElement>('[data-tube], .water-tools button')]
      all[Math.floor(Math.random() * all.length)].click()
      if (n % 3 === 0) await new Promise(requestAnimationFrame)
    }
  })
  await expect(page.locator('.rack')).toHaveAttribute('data-moving', 'false')
  await expect.poll(async () => {
    const { history } = await stateOf(page)
    return history.filter((h) => h !== 'add').length
  }).toBe(Number(await moves(page).textContent()))
  const state = await stateOf(page)
  expect(countColors(state.tubes)).toEqual(countColors(tubes))
  expect(Math.max(...state.tubes.map((t) => t.length))).toBeLessThanOrEqual(4)
  expect(state.tubes).toHaveLength(tubes.length + state.added)
  expect(state.added).toBeLessThanOrEqual(2)
  // 記録された手順を最初からたどると、今の配置になる
  let replayed: Tube[] = [...tubes]
  for (const step of state.history) replayed = step === 'add' ? [...replayed, []] : pourByRule(replayed, step)
  expect(state.tubes).toEqual(replayed)
  for (let n = state.history.length; n > 0; n--) await button(page, '元に戻す').click()
  await expect(button(page, '元に戻す')).toBeDisabled()
  await waitTubes(page, tubes)
  expect(failures).toEqual([])
})

test('試験管は2本まで追加でき、取り消しとリセットで元に戻る', async ({ page }) => {
  await open(page)
  const { tubes } = await start(page, 'やさしい')
  const add = button(page, /試験管を追加/)
  await expect(button(page, '元に戻す')).toBeDisabled()
  await add.click()
  await add.click()
  await expect(add).toBeDisabled()
  await expect(add).toContainText('あと0本')
  await expect(page.locator('[data-tube]')).toHaveCount(tubes.length + 2)
  await expect(moves(page)).toHaveText('0')
  await button(page, '元に戻す').click()
  await expect(page.locator('[data-tube]')).toHaveCount(tubes.length + 1)
  await pour(page, { from: 0, to: tubes.length }) // 追加した試験管へ注ぐ
  await waitTubes(page, pourByRule([...tubes, []], { from: 0, to: tubes.length }))
  await button(page, 'リセット').click()
  await page.getByRole('dialog').getByRole('button', { name: '最初に戻す' }).click()
  await expect(page.locator('[data-tube]')).toHaveCount(tubes.length)
  await expect(moves(page)).toHaveText('0')
  await expect(add).toContainText('あと2本')
  await waitTubes(page, tubes)
  await solve(page, tubes)
})

for (const [way, name] of [['undo', '元に戻す'], ['add', '試験管を追加する']] as const) {
  test(`行き詰まると続け方を案内し、案内どおり${name}とクリアできる`, async ({ page }) => {
    test.setTimeout(60_000)
    await open(page)
    let state = await start(page, 'むずかしい')
    let end = findDeadEnd(state.tubes)
    while (!end) {
      await button(page, '問題選択に戻る').click()
      await button(page, 'むずかしい').click()
      await page.getByRole('dialog').getByRole('button', { name: '新しく始める' }).click()
      await expect(moves(page)).toHaveText('0')
      state = await stateOf(page)
      end = findDeadEnd(state.tubes)
    }
    for (const step of end.path) await pour(page, step)
    // ヒントを押さなくても案内する
    await expect(guide(page)).toContainText('このままではクリアできないようです')
    await expect(guide(page)).toContainText('「元に戻す」を1回')
    await expect(page.locator('.water-tools .suggested').first()).toHaveText('元に戻す')
    await button(page, 'ヒント').click()
    await expect(guide(page)).toContainText('このままではクリアできないようです')
    if (way === 'undo') {
      await button(page, '元に戻す').click()
      await expect(guide(page)).not.toContainText('クリアできない')
    } else {
      const text = (await guide(page).textContent())!
      const times = Number(/「試験管を追加」を(\d)回/.exec(text)?.[1] ?? 0)
      if (!times) await button(page, '元に戻す').click()
      for (let n = 0; n < times; n++) await button(page, /試験管を追加/).click()
    }
    await button(page, 'ヒント').click()
    await expect(guide(page)).toContainText('点線の試験管へ')
    await page.waitForTimeout(300)
    await solve(page, (await stateOf(page)).tubes)
    await expect(cleared(page)).toContainText(/累計クリア数.*1回/)
  })
}

test('別のゲーム・再読み込み・問題選択の後も、配置・追加した試験管・取り消しの履歴が残る', async ({ page }) => {
  await open(page)
  const { tubes } = await start(page, 'ふつう')
  const [first, second] = pathOf(tubes)
  await pour(page, first)
  await button(page, /試験管を追加/).click()
  await pour(page, second)
  const expected = pourByRule([...pourByRule(tubes, first), []], second)
  await waitTubes(page, expected)
  const check = async () => {
    await button(page, /続きから.*ふつう/).click()
    await expect(moves(page)).toHaveText('2')
    await expect(page.locator('[data-tube]')).toHaveCount(tubes.length + 1)
    await expect(button(page, /試験管を追加/)).toContainText('あと1本')
    await waitTubes(page, expected)
  }
  await page.getByRole('link', { name: 'ホームへ戻る' }).click()
  await page.getByRole('link', { name: '駐車場脱出パズル' }).click()
  await button(page, 'やさしい').click()
  await expect(page.locator('[data-car]').first()).toBeVisible()
  await open(page) // 駐車場の画面から直接移っても、混ざらない
  await check()
  await page.reload()
  await check()
  await button(page, '問題選択に戻る').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ウォーターソートパズル')
  await check()
  for (let n = 0; n < 3; n++) await button(page, '元に戻す').click()
  await expect(button(page, '元に戻す')).toBeDisabled()
  await waitTubes(page, tubes)
  await page.goto('./#/game/parking')
  await expect(button(page, /続きから.*やさしい/)).toBeVisible()
})

test('クリア後に問題選択へ戻ると「続きから」は出ず、再読み込みしても二重に数えない', async ({ page }) => {
  await open(page)
  await solve(page, (await start(page, 'やさしい')).tubes)
  await expect(cleared(page)).toContainText('1回')
  await button(page, '問題選択に戻る').click()
  await expect(button(page, 'ふつう')).toBeVisible()
  await expect(button(page, /続きから/)).toHaveCount(0)
  await page.reload()
  await expect(button(page, 'ふつう')).toBeVisible()
  await expect(button(page, /続きから/)).toHaveCount(0)
  expect(await totals(page, 'water-sort')).toEqual({ count: 1, byVariant: { easy: 1 } })
  await page.goto('./#/records')
  await expect(page.getByRole('region', { name: 'ウォーターソートパズル' })).toContainText('1回')
})

test('注水と、そろったとき・クリア時の演出は短く、終わると消える', async ({ page }) => {
  await open(page)
  const { tubes } = await start(page, 'やさしい')
  const path = pathOf(tubes)
  const rack = page.locator('.rack')
  const animations = () => page.locator('.rack').evaluate((root) => root.getAnimations({ subtree: true })
    .filter((a) => a instanceof CSSAnimation)
    .map((a) => ({ name: (a as CSSAnimation).animationName, end: Number(a.effect!.getComputedTiming().endTime) })))
  await tube(page, path[0].from).click()
  await tube(page, path[0].to).click()
  await expect(rack).toHaveAttribute('data-moving', 'true')
  await expect(rack).toHaveAttribute('data-moving', 'false', { timeout: 2000 })
  let sparkled = false
  let now = pourByRule(tubes, path[0])
  for (const step of path.slice(1)) {
    await pour(page, step)
    now = pourByRule(now, step)
    if (sparkled || now[step.to].length < 4 || new Set(now[step.to]).size > 1 || sortedByRule(now)) continue
    sparkled = true
    const list = await animations()
    expect(list.filter((a) => a.name === 'spark')).toHaveLength(8)
    expect(Math.max(...list.filter((a) => a.end !== Infinity).map((a) => a.end))).toBeLessThanOrEqual(1500)
  }
  expect(sparkled).toBe(true)
  await expect(cleared(page)).toBeVisible()
  const list = await animations()
  expect(list.filter((a) => a.name === 'fall').length).toBeGreaterThan(20)
  expect(Math.max(...list.map((a) => a.end))).toBeLessThanOrEqual(2500)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.waitForTimeout(2600)
  const opacities = await page.locator('.confetti i').evaluateAll((els) => els.map((e) => Number(getComputedStyle(e).opacity)))
  expect(Math.max(...opacities)).toBe(0)
})

test('動きを減らす設定では、注水と演出の動きを省く', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  const { tubes } = await start(page, 'やさしい')
  const [first] = pathOf(tubes)
  await pour(page, first)
  await expect(page.locator('.rack')).toHaveAttribute('data-moving', 'false', { timeout: 100 })
  await solve(page, pourByRule(tubes, first))
  await expect(page.locator('.confetti')).toBeHidden()
  expect(await page.locator('.water').evaluate((root) => root.getAnimations({ subtree: true }).length)).toBe(0)
})

for (const [width, height] of [[320, 568], [375, 667], [412, 839]]) {
  test(`幅${width}pxで14本でも押しやすく、横にはみ出さず、クリア後すぐに選択肢が見える`, async ({ page }) => {
    test.setTimeout(60_000)
    await page.setViewportSize({ width, height })
    await open(page)
    await page.reload()
    let state = await start(page, 'むずかしい')
    while (state.tubes.length < 12) { // 10色の問題が出るまで選び直す
      await button(page, '問題選択に戻る').click()
      await expect(button(page, /続きから/)).toBeVisible()
      const before = (await saved(page))!.puzzleId
      await button(page, 'むずかしい').and(page.locator(':not(.primary)')).click()
      await page.getByRole('dialog').getByRole('button', { name: '新しく始める' }).click()
      await expect.poll(async () => (await saved(page))!.puzzleId).not.toBe(before)
      state = await stateOf(page)
    }
    for (let n = 0; n < 2; n++) await button(page, /試験管を追加/).click()
    await expect(page.locator('[data-tube]')).toHaveCount(14)
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await fits()
    const boxes = await page.locator('[data-tube]').evaluateAll((els) => els.map((e) => {
      const { left, right, top, bottom, width, height } = e.getBoundingClientRect()
      return { left, right, top, bottom, width, height }
    }))
    expect(Math.min(...boxes.map((b) => b.width))).toBeGreaterThanOrEqual(width < 360 ? 40 : 44)
    expect(Math.min(...boxes.map((b) => b.height))).toBeGreaterThanOrEqual(130)
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
      expect(a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5).toBe(true)
    }))
    const heights = await page.locator('a, button:not([data-tube])').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(48)
    if (height > 800) {
      // 一般的なスマートフォンでは、盤面とすべてのボタンが送らずに収まる
      await page.evaluate(() => scrollTo(0, 0))
      await expect(button(page, '問題選択に戻る')).toBeInViewport({ ratio: 1 })
    }
    await solve(page, [...state.tubes, [], []])
    await fits()
    for (const choice of await cleared(page).locator('button, a').all()) await expect(choice).toBeInViewport({ ratio: 1 })
  })
}

test('次の問題を裏側の処理で用意し、使えない環境でも画面側で作って遊べる', async ({ page }) => {
  const failures: string[] = []
  page.on('pageerror', (e) => failures.push(e.message))
  await open(page)
  const working = page.waitForEvent('worker')
  await start(page, 'むずかしい')
  expect((await working).url()).toContain('worker')
  await page.addInitScript(() => { window.Worker = class { constructor() { throw new Error('使用不可') } } as never })
  await page.reload()
  await button(page, 'やさしい').click()
  await page.getByRole('dialog').getByRole('button', { name: '新しく始める' }).click()
  await expect.poll(async () => (await stateOf(page)).tubes.length).toBeLessThanOrEqual(6)
  await solve(page, (await stateOf(page)).tubes)
  await button(page, '次の問題').click()
  await expect(moves(page)).toHaveText('0')
  expect(failures).toEqual([])
})

test('キーボードだけでも注げる', async ({ page, isMobile }) => {
  test.skip(isMobile, 'PC向けの操作')
  await open(page)
  const { tubes } = await start(page, 'やさしい')
  const [first] = pathOf(tubes)
  await tube(page, first.from).focus()
  await page.keyboard.press('Enter')
  await tube(page, first.to).focus()
  await page.keyboard.press('Space')
  await expect(moves(page)).toHaveText('1')
  await waitTubes(page, pourByRule(tubes, first))
})

test('通信を切って再起動しても、出題・ヒント・再開ができる', async ({ browserName, baseURL }, info) => {
  test.skip(browserName !== 'chromium', '永続プロファイルでの検証はChromiumで行う')
  test.setTimeout(90_000) // ブラウザを何度も起動し、公開URLからの読み込みも待つ
  const profile = info.outputPath('profile')
  const online = await chromium.launchPersistentContext(profile, { baseURL })
  await online.pages()[0].goto('./')
  await expect(online.pages()[0].getByTestId('offline-status')).toHaveText('オフラインで起動できます', { timeout: 30_000 })
  await online.close()

  const offline = await chromium.launchPersistentContext(profile, { baseURL, offline: true })
  const page = offline.pages()[0]
  await open(page)
  const working = page.waitForEvent('worker')
  const { tubes } = await start(page, 'むずかしい')
  await working
  // 背景の木目の画像も、圏外で読み込める
  expect(await page.locator('.wood').evaluate(async (wood) => {
    const image = new Image()
    image.src = /url\("(.+?)"\)/.exec(getComputedStyle(wood).backgroundImage)![1]
    return image.decode().then(() => image.naturalWidth, () => 0)
  })).toBeGreaterThan(0)
  await button(page, 'ヒント').click()
  await expect(guide(page)).toContainText('点線の試験管へ')
  const [first] = pathOf(tubes)
  await pour(page, first)
  const after = pourByRule(tubes, first)
  await waitTubes(page, after)
  await offline.close()

  const again = await chromium.launchPersistentContext(profile, { baseURL, offline: true })
  await open(again.pages()[0])
  await button(again.pages()[0], /続きから/).click()
  await expect(moves(again.pages()[0])).toHaveText('1')
  await solve(again.pages()[0], after)
  await again.close()
})

test('効果音がONのときだけ、流れ出す瞬間に合わせて注水の音が鳴り、続けて注ぐと前の音は止まる', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { waves: { delay: number; seconds: number; peak: number; stopped: boolean }[] }
    w.waves = []
    if (!('AudioBufferSourceNode' in window)) return
    const { start, stop } = AudioBufferSourceNode.prototype
    const found = new Map<AudioBufferSourceNode, (typeof w.waves)[number]>()
    AudioBufferSourceNode.prototype.start = function (at = 0) {
      const wave = { delay: at - this.context.currentTime, seconds: this.buffer!.duration, peak: Math.max(...this.buffer!.getChannelData(0).map(Math.abs)), stopped: false }
      w.waves.push(wave)
      found.set(this, wave)
      start.call(this, at)
    }
    AudioScheduledSourceNode.prototype.stop = function (at) { const wave = found.get(this as AudioBufferSourceNode); if (wave) wave.stopped = true; stop.call(this, at) }
  })
  const waves = () => page.evaluate(() => (window as unknown as { waves: { delay: number; seconds: number; peak: number; stopped: boolean }[] }).waves)
  await open(page)
  test.skip(!(await page.evaluate(() => 'AudioContext' in window)), 'このテスト用ブラウザは音声機能を持たない')
  const { tubes } = await start(page, 'ふつう')
  const [first, second, third] = pathOf(tubes)
  await pour(page, first)
  expect(await waves()).toEqual([])
  await page.evaluate(() => localStorage.setItem('himatsubushi:settings', '{"sound":true}'))
  await pour(page, second)
  await expect.poll(async () => (await waves()).length).toBe(1)
  await pour(page, third)
  await expect.poll(async () => (await waves()).length).toBe(2)
  const [a, b] = await waves()
  for (const { delay, seconds, peak } of [a, b]) {
    expect(delay).toBeCloseTo(0.21, 1)
    expect(seconds).toBeGreaterThan(0.4)
    expect(seconds).toBeLessThan(0.9)
    expect(peak).toBeGreaterThan(0.1)
    expect(peak).toBeLessThanOrEqual(0.25)
  }
  expect([a.stopped, b.stopped]).toEqual([true, false])
})
