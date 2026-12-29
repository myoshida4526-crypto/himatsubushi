// 注水の動きの計算。長さは盤面の絵の単位、時間はミリ秒、角度は度。画面には依存しない。
import type { Tube } from './tubes.ts'

export const TUBE_WIDTH = 40
export const TUBE_HEIGHT = 160
/** 液体1段の高さ。いっぱいに入れても、上に少し隙間が残る */
export const UNIT = 34
/** 選んだ試験管を持ち上げる高さ */
export const LIFT = 14
const LIP_GAP = 12
export const APPROACH = 210
const RETURN = 210
export const FALL = 90
export const PER_UNIT = 120

export type Layer = { color: number; top: number }
export type Point = { x: number; y: number }
/** 1本の試験管の見え方。layers は下から順で、top は底からの段数。slosh は液面の傾き */
export type TubeView = Point & { angle: number; layers: Layer[]; slosh: number }

export type Pouring = {
  from: number
  to: number
  count: number
  color: number
  source: Tube
  target: Tube
}

const flowTime = (count: number) => FALL + count * PER_UNIT
export const pourTime = (count: number) => APPROACH + flowTime(count) + FALL
export const totalTime = (count: number) => pourTime(count) + RETURN

export const layersOf = (tube: Tube, level = tube.length): Layer[] =>
  tube.map((color, i) => ({ color, top: Math.min(i + 1, level) })).filter(({ top }, i) => top > i)

/** 液面がちょうど注ぎ口に届く傾き */
export const spillAngle = (level: number) =>
  (Math.atan((TUBE_HEIGHT - level * UNIT) / (TUBE_WIDTH / 2)) * 180) / Math.PI

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const ease = (t: number) => t * t * (3 - 2 * t)
const mix = (a: number, b: number, t: number) => a + (b - a) * t

/** 傾けた試験管の注ぎ口が lip に来るときの、試験管の上端中央の位置 */
function hang(lip: Point, angle: number, side: number): Point {
  const r = (angle * Math.PI) / 180
  const half = (side * TUBE_WIDTH) / 2
  return { x: lip.x - half * Math.cos(r), y: lip.y - half * Math.sin(r) }
}

/**
 * 経過時間 t の見え方。from と to は、それぞれの試験管の上端中央の位置。
 * side は傾ける向き(1は右、-1は左)。胴体は反対側へ伸びる。
 */
export function pouringAt(p: Pouring, from: Point, to: Point, side: 1 | -1, t: number) {
  const flow = flowTime(p.count)
  const full = p.source.length
  const level = full - p.count * clamp((t - APPROACH) / (flow - FALL))
  const arrived = clamp((t - APPROACH - FALL) / (flow - FALL)) * p.count

  const lipOver = { x: to.x, y: to.y - LIP_GAP }
  const lipHome = { x: from.x + (side * TUBE_WIDTH) / 2, y: from.y }
  let lip = lipOver
  let tilt = spillAngle(level)
  if (t < APPROACH) {
    const k = ease(clamp(t / APPROACH))
    lip = { x: mix(lipHome.x, lipOver.x, k), y: mix(lipHome.y - LIFT, lipOver.y, k) }
    tilt *= k
  } else if (t > pourTime(p.count)) {
    const k = ease(clamp((t - pourTime(p.count)) / RETURN))
    lip = { x: mix(lipOver.x, lipHome.x, k), y: mix(lipOver.y, lipHome.y, k) }
    tilt *= 1 - k
  }

  const surface = to.y + TUBE_HEIGHT - (p.target.length + arrived) * UNIT
  const falling = t - APPROACH
  const stream = falling > 0 && falling < flow ? {
    x: to.x,
    top: mix(lipOver.y, surface, clamp((falling - (flow - FALL)) / FALL)),
    bottom: mix(lipOver.y, surface, clamp(falling / FALL)),
  } : undefined
  const pouredIn = [...p.target, ...Array<number>(p.count).fill(p.color)]
  const shaking = falling > FALL ? Math.sin(falling / 45) * 5 * Math.exp(-Math.max(0, falling - flow) / 90) : 0
  return {
    source: { ...hang(lip, tilt * side, side), angle: tilt * side, layers: layersOf(p.source, level), slosh: 0 } satisfies TubeView,
    target: { ...to, angle: 0, layers: layersOf(pouredIn, p.target.length + arrived), slosh: shaking } satisfies TubeView,
    stream,
    /** 液体が当たっている間だけ、しぶきを出す */
    splash: stream && falling > FALL && falling < flow - FALL / 2 ? { x: to.x, y: surface, phase: falling / 160 } : undefined,
  }
}

export type Layout = { width: number; height: number; places: Point[]; pitch: number }

/** 試験管を2段に並べる。places は各試験管の上端中央の位置 */
export function layoutOf(count: number): Layout {
  const top = 52
  const rowHeight = TUBE_HEIGHT + 46
  const columns = Math.ceil(count / 2)
  const width = Math.max(columns * 54, 300)
  const pitch = Math.min(width / columns, 74)
  const places = Array.from({ length: count }, (_, i) => {
    const row = i < columns ? 0 : 1
    const inRow = row ? count - columns : columns
    return { x: width / 2 + ((i - row * columns) - (inRow - 1) / 2) * pitch, y: top + row * rowHeight }
  })
  return { width, height: top + rowHeight + TUBE_HEIGHT + 18, places, pitch }
}
