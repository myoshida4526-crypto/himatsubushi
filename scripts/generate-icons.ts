// public/icon.svg から、ホーム画面用のPNGアイコンを作る。
import { readFileSync } from 'node:fs'
import sharp from 'sharp'

const rounded = readFileSync('public/icon.svg', 'utf8')
// iPhoneとAndroid(maskable)は端末側で角を切り抜くため、角丸のない全面背景にする。
const square = rounded.replace('rx="104"', 'rx="0"')
if (square === rounded) throw new Error('背景の角丸指定が見つかりません')

const save = (svg: string, size: number, name: string) =>
  sharp(Buffer.from(svg), { density: 144 }).resize(size, size).png().toFile(`public/${name}`)

await Promise.all([
  save(rounded, 192, 'icon-192.png'),
  save(rounded, 512, 'icon-512.png'),
  save(square, 512, 'icon-maskable-512.png'),
  save(square, 180, 'apple-touch-icon.png'),
])
