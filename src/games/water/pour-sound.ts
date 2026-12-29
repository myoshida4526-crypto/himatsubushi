// 注水の音の合成。録音素材は使わず、水の音の成り立ちに沿って作る。画面には依存しない。
//  - 水に巻き込まれた泡が、それぞれ高さを上げながら短く鳴る(ぽこぽこ、ちょろちょろ)
//  - 流れの雑音が、試験管に残った空気の長さに応じて響く(水かさが増えるほど高くなる)
import { FALL, PER_UNIT, TUBE_HEIGHT, UNIT } from './pouring.ts'

/** 試験管の長さ(m)と音速(m/s)。片側が閉じた管は、長さの4倍の波長で響く */
const TUBE_METERS = 0.16
const SPEED_OF_SOUND = 343
/** 波形の細かさ。水の音に要る高さまでを含み、スマートフォンでも操作を妨げずに計算できる */
export const RATE = 24_000
const PEAK = 0.22
const TAIL = 0.24
/** 1秒あたりの泡の数 */
const SMALL_BUBBLES = 110
const LARGE_BUBBLES = 14

const resonance = (level: number) =>
  Math.min(2400, SPEED_OF_SOUND / (4 * TUBE_METERS * (1 - (level * UNIT) / TUBE_HEIGHT)))
const between = (from: number, to: number, k: number) => from * (to / from) ** k

/**
 * 注ぎ口から流れ出した瞬間に始まる、1回分の波形。
 * level は注ぐ前に入っている段数、count は注ぐ段数。
 */
export function pourSound({ level, count }: { level: number; count: number }, random = Math.random, rate = RATE): Float32Array<ArrayBuffer> {
  const fall = FALL / 1000
  const end = fall + (count * PER_UNIT) / 1000
  const out = new Float32Array(Math.ceil((end + TAIL) * rate))
  /** 水が当たっている強さ */
  const force = (t: number) =>
    Math.min(1, Math.max(0, (t - fall * 0.55) / 0.05)) * (t < end ? 1 : Math.exp(-(t - end) / 0.045))
  const pitch = (t: number) => resonance(level + count * Math.min(1, Math.max(0, (t - fall) / (end - fall))))

  // 流れの雑音。響く高さの周りだけを残す
  let [low, band, soft] = [0, 0, 0]
  for (let i = 0; i < out.length; i++) {
    const t = i / rate
    const noise = random() * 2 - 1
    const f = 2 * Math.sin((Math.PI * pitch(t)) / rate)
    low += f * band
    band += f * (noise - low - band / 3.5)
    soft += 0.35 * (noise - soft)
    out[i] = force(t) * (band * 0.2 + (noise - soft) * 0.035)
  }

  // 泡。小さい泡ほど高く、早く消える
  const bubble = (start: number, f: number, strength: number) => {
    const damping = 0.043 * f + 0.0014 * f ** 1.5
    const rise = damping * 0.12
    const step = Math.exp(-damping / rate)
    let fade = strength
    for (let i = Math.ceil(start * rate); i < out.length && fade > 0.002; i++, fade *= step) {
      const t = i / rate - start
      out[i] += fade * Math.min(1, t / 0.0008) * Math.sin(2 * Math.PI * f * (1 + (rise * t) / 2) * t)
    }
  }
  const scatter = (perSecond: number, make: (t: number) => void) => {
    for (let t = fall * 0.7; t < end + 0.07; t -= Math.log(1 - random()) / perSecond) make(t)
  }
  scatter(SMALL_BUBBLES, (t) => bubble(t, pitch(t) * between(0.9, 3.2, random()), force(t) * (0.12 + 0.3 * random() ** 2)))
  scatter(LARGE_BUBBLES, (t) => bubble(t, pitch(t) * between(0.6, 1.1, random()), force(t) * (0.35 + 0.35 * random())))

  const peak = out.reduce((max, v) => Math.max(max, Math.abs(v)), 0) || 1
  const fadeOut = Math.round(0.03 * rate)
  return out.map((v, i) => (v / peak) * PEAK * Math.min(1, (out.length - 1 - i) / fadeOut))
}
