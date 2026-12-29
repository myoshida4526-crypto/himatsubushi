import { expect, test } from 'vitest'
import { pourSound, RATE } from '../../src/games/water/pour-sound.ts'

/** 毎回同じ結果になる乱数 */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const make = (level: number, count: number, seed = 1) => pourSound({ level, count }, seeded(seed))
const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length)
const cut = (x: Float32Array, from: number, to: number) => x.subarray(Math.round(from * RATE), Math.round(to * RATE))
/** 帯域ごとの強さ */
function spectrum(x: Float32Array) {
  const bins: { f: number; power: number }[] = []
  for (let f = 100; f < 8000; f += 50) {
    // Goertzel法。1つの高さの強さを、三角関数を1回使うだけで求める
    const k = 2 * Math.cos((2 * Math.PI * f) / RATE)
    let [a, b] = [0, 0]
    for (let i = 0; i < x.length; i++) { const next = x[i] + k * a - b; b = a; a = next }
    bins.push({ f, power: a * a + b * b - k * a * b })
  }
  return bins
}
const centroid = (x: Float32Array) => {
  const s = spectrum(x)
  return s.reduce((n, { f, power }) => n + f * power, 0) / s.reduce((n, { power }) => n + power, 0)
}
const mean = (values: number[]) => values.reduce((a, b) => a + b) / values.length
const seeds = Array.from({ length: 12 }, (_, i) => i + 1)

test.each([1, 2, 3, 4])('%i段を注ぐ音は、流れている間だけ鳴り、自然に消える', (count) => {
  const x = make(0, count)
  const flow = 0.09 + 0.12 * count
  expect(x.length / RATE).toBeGreaterThan(flow)
  expect(x.length / RATE).toBeLessThan(flow + 0.35)
  expect(rms(cut(x, 0, 0.03))).toBeLessThan(rms(cut(x, 0.1, flow)) / 5)
  expect(Math.abs(x.at(-1)!)).toBeLessThan(0.001)
  expect(x.every(Number.isFinite)).toBe(true)
})

test('ほかの効果音と同じくらいの大きさで、音割れしない', () => {
  for (const seed of seeds) for (const [level, count] of [[0, 1], [0, 4], [3, 1], [1, 3]]) {
    const peak = Math.max(...make(level, count, seed).map(Math.abs))
    expect(peak).toBeGreaterThan(0.1)
    expect(peak).toBeLessThanOrEqual(0.25)
  }
})

test('一定の高さの電子音ではなく、広い範囲の音が混じる', () => {
  const bins = spectrum(cut(make(0, 4), 0.1, 0.55))
  const total = bins.reduce((n, { power }) => n + power, 0)
  const strongest = Math.max(...bins.map(({ power }) => power))
  expect(strongest / total).toBeLessThan(0.25)
  expect(bins.filter(({ power }) => power > strongest / 100).length).toBeGreaterThan(20)
})

test('水かさが増えるほど、音が高くなる', () => {
  const at = (level: number) => mean(seeds.map((seed) => centroid(cut(make(level, 1, seed), 0.08, 0.25))))
  const [empty, half, nearlyFull] = [at(0), at(2), at(3)]
  expect(half).toBeGreaterThan(empty * 1.1)
  expect(nearlyFull).toBeGreaterThan(half * 1.1)
  // 1回の注水の中でも高くなる
  const [early, late] = [[0.1, 0.25], [0.4, 0.55]].map(([a, b]) => mean(seeds.map((seed) => centroid(cut(make(0, 4, seed), a, b)))))
  expect(late).toBeGreaterThan(early * 1.1)
})

test('同じ注ぎ方でも、毎回少しずつ違う音になる', () => {
  expect(make(0, 2, 1)).not.toEqual(make(0, 2, 2))
})
