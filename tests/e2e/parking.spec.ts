// 公開版と同じアプリで駐車場脱出パズルを遊ぶ。問題と途中経過は、端末内に保存された内容から読み取る。
import { chromium, expect, test, type Page } from '@playwright/test'
import { cellsOf, rangeOf } from '../../src/games/parking/lot.ts'
import { nextMove } from '../../src/games/parking/solver.ts'
import type { ParkingState } from '../../src/games/parking/state.ts'
import { shortestEscape } from '../unit/parking-helpers.ts'
import { read, totals } from './harness.ts'

const open = (page: Page) => page.goto('./#/game/parking')
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const car = (page: Page, index: number) => page.locator(`[data-car="${index}"]`)
const cleared = (page: Page) => page.getByRole('region', { name: 'クリア' })
const moves = (page: Page) => page.locator('.moves strong')
const saved = async (page: Page) =>
  (await read<{ state: ParkingState; puzzleId: string } | undefined>(page, 'sessions', 'parking'))
const stateOf = async (page: Page) => (await saved(page))!.state
const waitPositions = (page: Page, positions: readonly number[]) =>
  expect.poll(async () => (await saved(page))?.state.positions).toEqual(positions)

async function start(page: Page, level: string) {
  // 選択画面が出るまで待つ。アプリより先に保存領域を開くと、空のまま作ってしまう。
  await expect(button(page, level)).toBeVisible()
  const before = (await saved(page))?.puzzleId
  await button(page, level).click()
  await expect(car(page, 0)).toBeVisible()
  await expect.poll(async () => (await saved(page))?.puzzleId ?? before).not.toBe(before)
  return stateOf(page)
}
const unitOf = async (page: Page) => (await page.locator('.area').boundingBox())!.width
/** 車の中央を押さえ、マスの数だけ前後に動かして離す */
async function drag(page: Page, s: ParkingState, index: number, cells: number, sideways = 0) {
  const target = car(page, index)
  await target.scrollIntoViewIfNeeded()
  const unit = (await unitOf(page)) / s.lot.size
  const box = (await target.boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  const [dx, dy] = s.lot.cars[index].vertical ? [sideways * unit, cells * unit] : [cells * unit, sideways * unit]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 4 })
  await page.mouse.up()
}
/** 画面に見えている車の位置が、期待する配置と一致するか */
async function expectShown(page: Page, s: ParkingState, positions: readonly number[]) {
  await expect.poll(async () => {
    const area = (await page.locator('.area').boundingBox())!
    const unit = area.width / s.lot.size
    return Promise.all(s.lot.cars.map(async ({ vertical }, i) => {
      const box = (await car(page, i).boundingBox())!
      return Math.round(((vertical ? box.y - area.y : box.x - area.x) / unit) * 10) / 10
    }))
  }).toEqual(positions)
}
async function solve(page: Page, s: ParkingState) {
  let positions = [...s.positions]
  let count = 0
  for (let move = nextMove(s.lot, positions); move; move = nextMove(s.lot, positions)) {
    await expect(cleared(page)).toHaveCount(0)
    await drag(page, s, move.car, move.to - positions[move.car])
    positions = positions.with(move.car, move.to)
    count++
    if (nextMove(s.lot, positions)) await expectShown(page, s, positions)
  }
  await expect(cleared(page)).toBeVisible()
  return count
}

for (const [level, id] of [['やさしい', 'easy'], ['ふつう', 'normal'], ['むずかしい', 'hard']]) {
  test(`${level}をスライドで脱出し、移動回数・時間・累計を示して続けて遊べる`, async ({ page }) => {
    test.setTimeout(60_000)
    await open(page)
    const s = await start(page, level)
    expect(s.lot.size).toBe(id === 'easy' ? 5 : 6)
    const count = await solve(page, s)
    await expect(cleared(page)).toContainText(new RegExp(`移動回数\\s*${count}回`))
    await expect(cleared(page)).toContainText(new RegExp(`最短手数\\s*${shortestEscape(s.lot, s.positions)}回`))
    await expect(cleared(page)).toContainText(/プレイ時間\s*\d+秒/)
    await expect(cleared(page)).toContainText(new RegExp(`累計クリア数\\(${level}\\)\\s*1回`))
    await expect(cleared(page).locator('.stack > *')).toHaveText(['次の問題', '同じ問題に再挑戦', '問題選択に戻る', 'ホームに戻る'])
    const { puzzleId } = (await saved(page))!
    await button(page, '次の問題').click()
    await expect(cleared(page)).toHaveCount(0)
    await expect.poll(async () => (await saved(page))!.puzzleId).not.toBe(puzzleId)
    expect(JSON.stringify(await stateOf(page))).not.toBe(JSON.stringify(s))
    await expect(moves(page)).toHaveText('0')
    expect(await totals(page, 'parking')).toEqual({ count: 1, byVariant: { [id]: 1 } })
  })
}

test('ヒントが示す車と移動先に従うだけで、むずかしいも脱出でき、同じ1回として数える', async ({ page }) => {
  test.setTimeout(60_000)
  await open(page)
  await start(page, 'むずかしい')
  for (let n = 0; n < 20 && !(await cleared(page).isVisible()); n++) {
    await button(page, 'ヒント').click()
    await expect(page.getByRole('status')).toContainText('点線の枠まで')
    const hinted = page.locator('.hinted-car')
    await expect(hinted).toHaveCount(1)
    await expect(hinted).toHaveAccessibleName(/ヒント$/)
    const before = Number(await moves(page).textContent())
    const from = (await hinted.boundingBox())!
    const to = (await page.getByTestId('target').boundingBox())!
    const [x, y] = [from.x + from.width / 2, from.y + from.height / 2]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + to.x - from.x, y + to.y - from.y, { steps: 3 })
    await page.mouse.up()
    await expect(page.getByTestId('target')).toHaveCount(0)
    if (await cleared(page).isVisible()) break
    await expect(moves(page)).toHaveText(String(before + 1))
    await page.waitForTimeout(200) // 車が枠に収まる動きを待つ
  }
  await expect(cleared(page)).toContainText(/累計クリア数.*1回/)
  expect(await totals(page, 'parking')).toEqual({ count: 1, byVariant: { hard: 1 } })
})

test('車は前後にだけ動き、壁や他の車で止まり、半マス未満なら元に戻る', async ({ page }) => {
  await open(page)
  const s = await start(page, 'ふつう')
  let positions = [...s.positions]
  let count = 0
  for (const [i] of s.lot.cars.entries()) {
    if (i === 0) continue
    await drag(page, s, i, 0, 3) // 横へ引いても動かない
    await expectShown(page, s, positions)
    for (const far of [-9, 9]) {
      const [min, max] = rangeOf(s.lot, positions, i)
      const to = far < 0 ? min : max
      if (to !== positions[i]) count++
      await drag(page, s, i, far)
      positions = positions.with(i, to)
      await expectShown(page, s, positions)
      await expect(moves(page)).toHaveText(String(count))
    }
  }
  const used = s.lot.cars.flatMap((_, i) => cellsOf(s.lot, positions, i))
  expect(new Set(used).size).toBe(used.length)
  const free = s.lot.cars.findIndex((_, i) => { const [min, max] = rangeOf(s.lot, positions, i); return i > 0 && max > min })
  const [min] = rangeOf(s.lot, positions, free)
  await drag(page, s, free, positions[free] > min ? -0.4 : 0.4)
  await expectShown(page, s, positions)
  await expect(moves(page)).toHaveText(String(count))
  await car(page, free).click()
  await expect(page.getByRole('status')).toContainText('スライドしてください')
})

test('最短手数は押すまで見えず、動かした後も初期配置からの回数を示し、超えても記録は変わらない', async ({ page }) => {
  await open(page)
  const s = await start(page, 'やさしい')
  const shortest = shortestEscape(s.lot, s.positions)!
  const shown = page.locator('.parking').getByText(/最短手数\s*\d+回/)
  await expect(shown).toHaveCount(0)
  // 遠回りになる往復を2回加える
  const i = s.lot.cars.findIndex((_, n) => { const [min, max] = rangeOf(s.lot, s.positions, n); return n > 0 && max > min })
  const [min, max] = rangeOf(s.lot, s.positions, i)
  const far = s.positions[i] === max ? min : max
  await drag(page, s, i, far - s.positions[i])
  await expectShown(page, s, s.positions.with(i, far))
  await button(page, '最短手数を見る').click()
  await expect(shown).toHaveText(new RegExp(`${shortest}回`))
  await expect(button(page, '最短手数を見る')).toHaveCount(0)
  await drag(page, s, i, s.positions[i] - far)
  await expectShown(page, s, s.positions)
  await expect(shown).toHaveText(new RegExp(`${shortest}回`))
  // 開き直すと、また隠れている
  await button(page, '問題選択に戻る').click()
  await button(page, /続きから/).click()
  await expect(button(page, '最短手数を見る')).toBeVisible()
  await expect(shown).toHaveCount(0)
  await solve(page, s)
  await expect(cleared(page)).toContainText(new RegExp(`移動回数\\s*${shortest + 2}回`))
  await expect(cleared(page)).toContainText(new RegExp(`最短手数\\s*${shortest}回`))
  await expect(cleared(page)).toContainText(/累計クリア数.*1回/)
  expect(await totals(page, 'parking')).toEqual({ count: 1, byVariant: { easy: 1 } })
  await button(page, '次の問題').click()
  await expect(button(page, '最短手数を見る')).toBeVisible()
})

test('脱出の演出は1〜1.5秒で、排気煙は消え、待たずに次の問題へ進める', async ({ page }) => {
  await open(page)
  await solve(page, await start(page, 'やさしい'))
  const animations = await page.locator('.parking').evaluate((root) => root.getAnimations({ subtree: true })
    .filter((a) => a instanceof CSSAnimation)
    .map((a) => ({ name: (a as CSSAnimation).animationName, end: Number(a.effect!.getComputedTiming().endTime) })))
  expect(animations.filter((a) => a.name === 'escape')).toHaveLength(1)
  expect(animations.filter((a) => a.name === 'puff').length).toBeGreaterThanOrEqual(5)
  const end = Math.max(...animations.map((a) => a.end))
  expect(end).toBeGreaterThanOrEqual(1000)
  expect(end).toBeLessThanOrEqual(1500)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.waitForTimeout(1600)
  const opacities = await page.locator('.puff').evaluateAll((els) => els.map((e) => Number(getComputedStyle(e).opacity)))
  expect(Math.max(...opacities)).toBe(0)
  // 赤い車は駐車場の外へ出きっている
  const [car0, area] = [(await car(page, 0).boundingBox())!, (await page.locator('.area').boundingBox())!]
  expect(car0.x).toBeGreaterThan(area.x + area.width)
  await button(page, '次の問題').click()
  await expect(page.locator('.puff')).toHaveCount(0)
  // 2問目は演出の途中で次へ進む
  await expect.poll(async () => (await saved(page))!.state.history.length).toBe(0)
  const { puzzleId } = (await saved(page))!
  await solve(page, await stateOf(page))
  // 演出がまだ動いている間に、画面に見えていて他のものに隠れていないボタンを押す。
  // 混み合った環境では描画が遅くなるため、経過時間ではなく演出の状態で確かめる。
  const pressed = await page.waitForFunction(() => {
    const next = [...document.querySelectorAll('button')].find((b) => b.textContent === '次の問題')
    if (!next || next.disabled) return undefined
    const { x, y, width, height } = next.getBoundingClientRect()
    if (document.elementFromPoint(x + width / 2, y + height / 2) !== next) return undefined
    const running = document.getAnimations().filter((a) => a instanceof CSSAnimation && a.animationName === 'escape' && a.playState === 'running').length
    next.click()
    return { running }
  })
  expect(await pressed.jsonValue()).toEqual({ running: 1 })
  await expect.poll(async () => (await saved(page))!.puzzleId).not.toBe(puzzleId)
  await expect(cleared(page)).toHaveCount(0)
})

test('動きを減らす設定では、脱出の演出を省く', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  await solve(page, await start(page, 'やさしい'))
  for (const puff of await page.locator('.puff').all()) await expect(puff).toBeHidden()
  expect(await page.locator('.parking').evaluate((root) => root.getAnimations({ subtree: true }).length)).toBe(0)
})

type Saved = { state: ParkingState; puzzleId: string; playMs: number; replay?: boolean }
const session = async (page: Page) => (await read<Saved>(page, 'sessions', 'parking'))
const playMs = async (page: Page) => (await read<{ playMs: number }>(page, 'records', 'parking')).playMs
/** クリア画面から再挑戦を始め、最初からの状態になったことを確かめる */
async function replay(page: Page, s: ParkingState) {
  const { puzzleId } = await session(page)
  await button(page, '同じ問題に再挑戦').click()
  await expect(cleared(page)).toHaveCount(0)
  await expect.poll(async () => (await session(page)).puzzleId).not.toBe(puzzleId)
  expect((await session(page)).state).toEqual(s)
  expect((await session(page)).playMs).toBeLessThan(1000)
  await expectShown(page, s, s.positions)
  await expect(moves(page)).toHaveText('0')
  await expect(button(page, '元に戻す')).toBeDisabled()
  await expect(button(page, '最短手数を見る')).toBeVisible()
}

test('同じ問題に何度でも最初から再挑戦でき、クリア数は増えず、プレイ時間は累計に加わる', async ({ page }) => {
  test.setTimeout(60_000)
  await open(page)
  const s = await start(page, 'やさしい')
  await button(page, '最短手数を見る').click()
  await solve(page, s)
  await expect(cleared(page)).toContainText(/累計クリア数.*1回/)
  await expect(cleared(page).getByRole('heading')).toHaveText('クリア!')
  for (let n = 0; n < 3; n++) {
    const before = await playMs(page)
    await replay(page, s)
    const count = await solve(page, s)
    await expect(cleared(page).getByRole('heading')).toHaveText('クリア!(再挑戦)')
    await expect(cleared(page)).toContainText(new RegExp(`移動回数\\s*${count}回`))
    await expect(cleared(page)).toContainText(new RegExp(`最短手数\\s*${shortestEscape(s.lot, s.positions)}回`))
    await expect(cleared(page)).toContainText(/累計クリア数.*1回/)
    await expect(page.locator('.puff').first()).toBeAttached()
    const spent = (await session(page)).playMs
    expect(spent).toBeGreaterThan(0)
    expect(Math.abs((await playMs(page)) - before - spent)).toBeLessThan(1)
  }
  expect(await totals(page, 'parking')).toEqual({ count: 1, byVariant: { easy: 1 } })
  // 次の問題は、再挑戦ではなく通常どおり数える
  const { puzzleId } = await session(page)
  await button(page, '次の問題').click()
  await expect.poll(async () => (await session(page)).puzzleId).not.toBe(puzzleId)
  expect((await session(page)).replay).toBeFalsy()
  await solve(page, await stateOf(page))
  await expect(cleared(page)).toContainText(/累計クリア数.*2回/)
  await expect(cleared(page).getByRole('heading')).toHaveText('クリア!')
})

test('再挑戦を中断して再開しても、再挑戦のまま続き、クリア数は増えない', async ({ page }) => {
  await open(page)
  const s = await start(page, 'ふつう')
  await solve(page, s)
  await expect(cleared(page)).toContainText(/累計クリア数.*1回/)
  await replay(page, s)
  const first = nextMove(s.lot, s.positions)!
  await drag(page, s, first.car, first.to - s.positions[first.car])
  const after = s.positions.with(first.car, first.to)
  await waitPositions(page, after)
  const resume = async () => {
    await button(page, '続きから(ふつう・再挑戦)').click()
    await expect(moves(page)).toHaveText('1')
    await expectShown(page, s, after)
  }
  await button(page, '問題選択に戻る').click()
  await resume()
  await page.reload()
  await resume()
  await solve(page, { ...s, positions: after })
  await expect(cleared(page).getByRole('heading')).toHaveText('クリア!(再挑戦)')
  await expect(cleared(page)).toContainText(/累計クリア数.*1回/)
  await page.reload()
  await expect(button(page, 'ふつう')).toBeVisible()
  await expect(button(page, /続きから/)).toHaveCount(0)
  expect(await totals(page, 'parking')).toEqual({ count: 1, byVariant: { normal: 1 } })
})

test('最初のクリアを記録できていないときは、確認なしに再挑戦へ進まず、回復後に1回だけ記録する', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (sessionStorage.getItem('broken')) throw new DOMException('容量不足', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await page.goto('./#/game/parking')
  const s = await start(page, 'やさしい')
  await page.evaluate(() => sessionStorage.setItem('broken', '1'))
  await solve(page, s)
  await expect(cleared(page).getByRole('alert')).toContainText('クリアを記録できませんでした')
  await button(page, '同じ問題に再挑戦').click()
  await expect(page.getByRole('dialog')).toContainText('記録できていません')
  await page.getByRole('dialog').getByRole('button', { name: 'やめる' }).click()
  await page.evaluate(() => sessionStorage.removeItem('broken'))
  await replay(page, s)
  expect(await totals(page, 'parking')).toEqual({ count: 1, byVariant: { easy: 1 } })
  await solve(page, s)
  await expect(cleared(page)).toContainText(/累計クリア数.*1回/)
})

test('何回でも元に戻せ、リセットで最初の配置に戻る', async ({ page }) => {
  await open(page)
  const s = await start(page, 'やさしい')
  const i = s.lot.cars.findIndex((_, n) => { const [min, max] = rangeOf(s.lot, s.positions, n); return n > 0 && max > min })
  const [min, max] = rangeOf(s.lot, s.positions, i)
  const far = s.positions[i] === max ? min : max
  await expect(button(page, '元に戻す')).toBeDisabled()
  const shuttle = async (times: number) => {
    for (let n = 0; n < times; n++) {
      await drag(page, s, i, n % 2 ? s.positions[i] - far : far - s.positions[i])
      await expectShown(page, s, s.positions.with(i, n % 2 ? s.positions[i] : far))
    }
  }
  await shuttle(11)
  await expect(moves(page)).toHaveText('11')
  for (let n = 10; n >= 0; n--) {
    await button(page, '元に戻す').click()
    await expect(moves(page)).toHaveText(String(n))
  }
  await expect(button(page, '元に戻す')).toBeDisabled()
  await expectShown(page, s, s.positions)
  await shuttle(1)
  await button(page, 'リセット').click()
  await page.getByRole('dialog').getByRole('button', { name: '最初に戻す' }).click()
  await expect(moves(page)).toHaveText('0')
  await expectShown(page, s, s.positions)
  await waitPositions(page, s.positions)
})

test('別のゲーム・再読み込み・問題選択の後も、配置と取り消しの履歴が残る', async ({ page }) => {
  await open(page)
  const s = await start(page, 'むずかしい')
  let positions = [...s.positions]
  for (let n = 0; n < 3; n++) {
    const move = nextMove(s.lot, positions)!
    await drag(page, s, move.car, move.to - positions[move.car])
    positions = positions.with(move.car, move.to)
    await expectShown(page, s, positions)
  }
  const check = async () => {
    await button(page, /続きから.*むずかしい/).click()
    await expect(moves(page)).toHaveText('3')
    await expectShown(page, s, positions)
  }
  await page.getByRole('link', { name: 'ホームへ戻る' }).click()
  await page.getByRole('link', { name: '数独' }).click()
  await button(page, '4×4 やさしい').click()
  await expect(page.locator('[data-cell]')).toHaveCount(16)
  // 数独の画面から直接移っても、混ざらない
  await open(page)
  await check()
  await page.reload()
  await check()
  await button(page, '問題選択に戻る').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('駐車場脱出パズル')
  await check()
  for (let n = 2; n >= 0; n--) {
    await button(page, '元に戻す').click()
    await expect(moves(page)).toHaveText(String(n))
  }
  await expectShown(page, s, s.positions)
  await page.goto('./#/game/sudoku')
  await expect(button(page, /続きから.*4×4 やさしい/)).toBeVisible()
})

test('クリア後に問題選択へ戻ると「続きから」は出ず、再読み込みしても二重に数えない', async ({ page }) => {
  await open(page)
  await solve(page, await start(page, 'やさしい'))
  await expect(cleared(page)).toContainText('1回')
  await button(page, '問題選択に戻る').click()
  await expect(button(page, 'ふつう')).toBeVisible()
  await expect(button(page, /続きから/)).toHaveCount(0)
  await page.reload()
  await expect(button(page, 'ふつう')).toBeVisible()
  await expect(button(page, /続きから/)).toHaveCount(0)
  expect(await totals(page, 'parking')).toEqual({ count: 1, byVariant: { easy: 1 } })
  await page.goto('./#/records')
  await expect(page.getByRole('region', { name: '駐車場脱出パズル' })).toContainText('1回')
})

test('指でスライドしても画面は動かず、中断されると車が元に戻る', async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== 'chromium' || !isMobile, '指の動きの再現はAndroid相当の環境で行う')
  await page.setViewportSize({ width: 360, height: 420 }) // 縦に動かせる余地を作る
  await open(page)
  const s = await start(page, 'ふつう')
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: { x: number; y: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  const scroll = () => page.evaluate(() => scrollY)
  const swipe = async (index: number, cells: number, end: 'touchEnd' | 'touchCancel') => {
    await car(page, index).evaluate((e) => e.scrollIntoView({ block: 'center' }))
    const unit = (await unitOf(page)) / s.lot.size
    const box = (await car(page, index).boundingBox())!
    const at = (n: number) => {
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
      return s.lot.cars[index].vertical ? { x, y: y + n * unit } : { x: x + n * unit, y }
    }
    const before = await scroll()
    await touch('touchStart', [at(0)])
    for (let n = 1; n <= 6; n++) await touch('touchMove', [at((cells * n) / 6)])
    await touch(end, [])
    expect(await scroll()).toBe(before)
  }
  let positions = [...s.positions]
  let vertical = 0
  // 赤い車の前は必ず縦向きの車がふさいでいるため、脱出の手順には縦の動きが含まれる。
  for (let move = nextMove(s.lot, positions); move; move = nextMove(s.lot, positions)) {
    await swipe(move.car, move.to - positions[move.car], 'touchCancel')
    await expectShown(page, s, positions)
    await swipe(move.car, move.to - positions[move.car], 'touchEnd')
    positions = positions.with(move.car, move.to)
    if (s.lot.cars[move.car].vertical) vertical++
    if (nextMove(s.lot, positions)) await expectShown(page, s, positions)
  }
  await expect(cleared(page)).toBeVisible()
  expect(vertical).toBeGreaterThan(0)
})

test('小さな画面でも横にはみ出さず、クリア後すぐに4つの選択肢が見える', async ({ page }) => {
  for (const [width, height] of [[320, 568], [375, 667]]) {
    await page.setViewportSize({ width, height })
    await open(page)
    await page.reload()
    const s = await start(page, 'ふつう')
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await fits()
    const heights = await page.locator('a, button:not([data-car])').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(48)
    expect((await unitOf(page)) / 6).toBeGreaterThanOrEqual(36) // 6×6でも1マス36px以上
    await expect(page.locator('.exit')).toBeInViewport({ ratio: 1 })
    await solve(page, s)
    await fits()
    await expect(page.locator('.exit')).toBeInViewport({ ratio: 1 }) // 脱出の演出も見える
    for (const choice of await cleared(page).locator('button, a').all()) await expect(choice).toBeInViewport({ ratio: 1 })
  }
})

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
  await expect(page.locator('.area')).toBeVisible()
  await expect.poll(async () => (await stateOf(page)).lot.size).toBe(5)
  await solve(page, await stateOf(page))
  await button(page, '次の問題').click()
  await expect(moves(page)).toHaveText('0')
  expect(failures).toEqual([])
})

test('キーボードの矢印でも、車を1マスずつ動かせる', async ({ page, isMobile }) => {
  test.skip(isMobile, 'PC向けの操作')
  await open(page)
  const s = await start(page, 'ふつう')
  const i = s.lot.cars.findIndex((_, n) => { const [min, max] = rangeOf(s.lot, s.positions, n); return n > 0 && max > min })
  const step = rangeOf(s.lot, s.positions, i)[1] > s.positions[i] ? 1 : -1
  const { vertical } = s.lot.cars[i]
  await car(page, i).focus()
  await page.keyboard.press(vertical ? 'ArrowLeft' : 'ArrowUp')
  await expect(moves(page)).toHaveText('0')
  await page.keyboard.press(vertical ? (step > 0 ? 'ArrowDown' : 'ArrowUp') : (step > 0 ? 'ArrowRight' : 'ArrowLeft'))
  await expect(moves(page)).toHaveText('1')
  await expectShown(page, s, s.positions.with(i, s.positions[i] + step))
})

test('通信を切って再起動しても、出題・ヒント・再開ができる', async ({ browserName, baseURL }, info) => {
  test.skip(browserName !== 'chromium', '永続プロファイルでの検証はChromiumで行う')
  const profile = info.outputPath('profile')
  const online = await chromium.launchPersistentContext(profile, { baseURL })
  await online.pages()[0].goto('./')
  await expect(online.pages()[0].getByTestId('offline-status')).toHaveText('オフラインで起動できます', { timeout: 30_000 })
  await online.close()

  const offline = await chromium.launchPersistentContext(profile, { baseURL, offline: true })
  const page = offline.pages()[0]
  await open(page)
  const working = page.waitForEvent('worker')
  const s = await start(page, 'むずかしい')
  await working
  await button(page, 'ヒント').click()
  await expect(page.getByTestId('target')).toBeVisible()
  const move = nextMove(s.lot, s.positions)!
  await drag(page, s, move.car, move.to - s.positions[move.car])
  const after = s.positions.with(move.car, move.to)
  await waitPositions(page, after)
  await offline.close()

  const again = await chromium.launchPersistentContext(profile, { baseURL, offline: true })
  await open(again.pages()[0])
  await button(again.pages()[0], /続きから/).click()
  await expectShown(again.pages()[0], s, after)
  await again.close()
})
