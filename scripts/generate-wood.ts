// ウォーターソートの背景に使う木目を、透過画像として作り直す。使い方: node scripts/generate-wood.ts
// CSSのグラデーションのままだと、注水の1コマごとに塗り直す環境があり、動きが重くなるため画像にする。
// 板の色は含めず、明暗の表示に合わせて water.css で敷く。
import { chromium } from '@playwright/test'
import sharp from 'sharp'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 396, height: 452 }, deviceScaleFactor: 2 })
await page.setContent(`<style>
  :root { --grain: rgb(58 34 16 / 0.2); --seam: rgb(40 22 10 / 0.5); background: transparent; }
  body {
    margin: 0; height: 100vh;
    background:
      repeating-linear-gradient(to bottom, var(--seam) 0 2px, transparent 2px 72px),
      repeating-linear-gradient(1.2deg, var(--grain) 0 1px, transparent 1px 7px, var(--grain) 7px 9px, transparent 9px 19px),
      radial-gradient(ellipse 60% 14% at 24% 30%, var(--grain), transparent),
      radial-gradient(ellipse 50% 10% at 78% 71%, var(--grain), transparent);
    box-shadow: inset 0 0 26px rgb(30 15 5 / 0.4);
  }
</style>`)
const image = await page.screenshot({ omitBackground: true })
await browser.close()
await sharp(image).webp({ quality: 80, alphaQuality: 85 }).toFile('src/games/water/wood.webp')
