import { createServer } from 'node:http'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import { expect, test } from '@playwright/test'

const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json',
}

test('新しい版は利用者が更新を押したときに適用され、端末内の記録は残る', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium' || !!process.env.E2E_BASE_URL, '手元のビルドをChromiumで検証する')
  const root = info.outputPath('site')
  cpSync('dist', root, { recursive: true })
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://localhost').pathname.replace('/himatsubushi/', '') || 'index.html'
    try {
      const body = readFileSync(join(root, path))
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'text/plain' }).end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>((done) => server.listen(0, done))
  try {
    await page.goto(`http://localhost:${(server.address() as AddressInfo).port}/himatsubushi/`)
    await expect(page.getByTestId('offline-status')).toHaveText('オフラインで起動できます')
    await expect(page.getByRole('button', { name: '更新する' })).toHaveCount(0)
    await page.evaluate(() => localStorage.setItem('update-test', '記録'))

    const html = join(root, 'index.html')
    writeFileSync(html, readFileSync(html, 'utf8').replace('<title>ひまつぶし</title>', '<title>新しい版</title>'))
    const sw = join(root, 'sw.js')
    const before = readFileSync(sw, 'utf8')
    const after = before.replace(/(url:"index\.html",revision:")[^"]+|(revision:")[^"]+(",url:"index\.html")/, '$1$2new$3')
    expect(after).not.toBe(before)
    writeFileSync(sw, after)

    await page.reload()
    await expect(page.getByRole('button', { name: '更新する' })).toBeVisible()
    await expect(page).toHaveTitle('ひまつぶし')
    await page.getByRole('button', { name: '更新する' }).click()
    await expect(page).toHaveTitle('新しい版')
    expect(await page.evaluate(() => localStorage.getItem('update-test'))).toBe('記録')
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
