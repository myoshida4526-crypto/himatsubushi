// メダルの絵。形と中央の絵はゲームごと、色と飾りは到達数ごとに変える。画像ファイルは使わない。
import type { ComponentChildren } from 'preact'
import type { GameId } from '../games.ts'
import type { Goal } from './medals.ts'

const at = (radius: number, turn: number, x = 50, y = 50) =>
  `${(x + radius * Math.sin(turn * 2 * Math.PI)).toFixed(1)} ${(y - radius * Math.cos(turn * 2 * Math.PI)).toFixed(1)}`
const polygon = (points: string[]) => `M${points.join('L')}Z`
const star = (x: number, y: number, r: number) =>
  polygon(Array.from({ length: 10 }, (_, i) => at(i % 2 ? r * 0.45 : r, i / 10, x, y)))
/** 四方に光る形 */
const sparkle = (x: number, y: number, r: number) =>
  polygon(Array.from({ length: 8 }, (_, i) => at(i % 2 ? r * 0.25 : r, i / 8, x, y)))

/** 外側の形。r を変えて縁と面に使う */
const SHAPES: Record<GameId, (r: number) => string> = {
  sudoku: (r) => `M${50 - r * 0.62} ${50 - r * 0.9}H${50 + r * 0.62}Q${50 + r * 0.9} ${50 - r * 0.9} ${50 + r * 0.9} ${50 - r * 0.62}V${50 + r * 0.62}Q${50 + r * 0.9} ${50 + r * 0.9} ${50 + r * 0.62} ${50 + r * 0.9}H${50 - r * 0.62}Q${50 - r * 0.9} ${50 + r * 0.9} ${50 - r * 0.9} ${50 + r * 0.62}V${50 - r * 0.62}Q${50 - r * 0.9} ${50 - r * 0.9} ${50 - r * 0.62} ${50 - r * 0.9}Z`,
  parking: (r) => `M${50 - r} 50A${r} ${r} 0 1 1 ${50 + r} 50A${r} ${r} 0 1 1 ${50 - r} 50Z`,
  'water-sort': (r) => polygon(Array.from({ length: 6 }, (_, i) => at(r * 1.04, i / 6))),
  quiz: (r) => `M${at(r * 0.93, 0)}${Array.from({ length: 12 }, (_, i) => `A${r * 0.27} ${r * 0.27} 0 0 1 ${at(r * 0.93, (i + 1) / 12)}`).join('')}Z`,
}

/** 中央の絵。50×50 の枠に描く */
const MOTIFS: Record<GameId, ComponentChildren> = {
  sudoku: (
    <>
      <path d="M31 31h38v38h-38zM43.7 31v38M56.3 31v38M31 43.7h38M31 56.3h38" fill="none" stroke-width="3" />
      <g stroke="none" font-size="11" font-weight="900" font-family="system-ui, sans-serif" text-anchor="middle">
        <text x="37.5" y="41.5">1</text><text x="50" y="54">2</text><text x="62.7" y="66.5">3</text>
      </g>
    </>
  ),
  parking: (
    <>
      <path d="M29 58v-8q0-4 5-5l5-9q1-2 4-2h13q3 0 5 2l6 9q4 1 4 5v8z" stroke="none" />
      <path d="M40 45l3.5-6.5h5v6.5zM52 45v-6.5h4.5l4 6.5z" fill="var(--face)" stroke="none" />
      <circle cx="39" cy="59" r="5.5" /><circle cx="61" cy="59" r="5.5" />
      <circle cx="39" cy="59" r="2" fill="var(--face)" stroke="none" /><circle cx="61" cy="59" r="2" fill="var(--face)" stroke="none" />
    </>
  ),
  'water-sort': (
    <>
      <path d="M41 45h18v15a9 9 0 0 1-18 0z" stroke="none" />
      <path d="M41 30v30a9 9 0 0 0 18 0v-30M37 30h26" fill="none" stroke-width="3" stroke-linecap="round" />
      <circle cx="47" cy="54" r="2" fill="var(--face)" stroke="none" /><circle cx="53" cy="60" r="1.6" fill="var(--face)" stroke="none" />
    </>
  ),
  quiz: (
    <>
      <path d="M31 31h38q4 0 4 4v22q0 4-4 4h-20l-9 9v-9h-9q-4 0-4-4v-22q0-4 4-4z" stroke="none" />
      <path d="M44 41q0-6 6-6t6 5.5q0 3.5-6 6v2" fill="none" stroke="var(--face)" stroke-width="3.6" stroke-linecap="round" />
      <circle cx="50" cy="55.5" r="2.3" fill="var(--face)" stroke="none" />
    </>
  ),
}

type Look = { rim: string; face: string; light: string; ink: string; decor?: ComponentChildren }
const threeStars = (fill: string) => [-0.1, 0, 0.1].map((turn) => {
  const [x, y] = at(39, 0.5 + turn).split(' ').map(Number)
  return <path key={turn} d={star(x, y, turn ? 6 : 7.5)} fill={fill} stroke="#fff" stroke-width="1" />
})
/** 左右の月桂樹 */
const laurel = (fill: string) => Array.from({ length: 10 }, (_, i) => {
  const turn = (i < 5 ? 0.57 + i * 0.065 : 0.43 - (i - 5) * 0.065)
  const [x, y] = at(37, turn).split(' ').map(Number)
  return <ellipse key={i} cx={x} cy={y} rx="2.6" ry="5.5" fill={fill} transform={`rotate(${turn * 360 + (i < 5 ? 25 : -25)} ${x} ${y})`} />
})
/** 宝石の面 */
const facets = (stroke: string) => (
  <path
    d={Array.from({ length: 8 }, (_, i) => `M${at(27, i / 8)}L${at(41, (i + 0.5) / 8)}M${at(27, i / 8)}L${at(41, (i - 0.5) / 8)}M${at(27, i / 8)}L${at(27, (i + 1) / 8)}`).join('')}
    fill="none" stroke={stroke} stroke-width="1.4" opacity="0.7"
  />
)
const LOOKS: Record<Exclude<Goal, 777>, Look> = {
  1: { rim: '#3f7d4a', face: '#dff0cf', light: '#f6ffe9', ink: '#2f6239', decor: (
    <path d="M50 15q-9-1-11-9q9-1 11 6q2-7 11-6q-2 8-11 9z" fill="#5fae5c" stroke="#3f7d4a" stroke-width="1.5" />
  ) },
  10: { rim: '#8a4a22', face: '#d58a52', light: '#efb384', ink: '#5e2d10' },
  30: { rim: '#8a4a22', face: '#d58a52', light: '#efb384', ink: '#5e2d10', decor: threeStars('#8a4a22') },
  50: { rim: '#7b858f', face: '#cfd6dc', light: '#f3f6f8', ink: '#46505a' },
  70: { rim: '#7b858f', face: '#cfd6dc', light: '#f3f6f8', ink: '#46505a', decor: threeStars('#5f6b76') },
  100: { rim: '#b07a08', face: '#f6c93a', light: '#ffec9c', ink: '#70490a' },
  200: { rim: '#b07a08', face: '#f6c93a', light: '#ffec9c', ink: '#70490a', decor: threeStars('#c4231b') },
  300: { rim: '#5b7fa6', face: '#e6f1fa', light: '#ffffff', ink: '#33557c', decor: laurel('#7fa3c8') },
  500: { rim: '#7d0a26', face: '#e0294f', light: '#ff8aa0', ink: '#ffffff', decor: facets('#ffc0cc') },
  1000: { rim: '#2f8fc4', face: '#c9f1ff', light: '#ffffff', ink: '#12608f', decor: (
    <>{facets('#5fbbe2')}{[[80, 20, 11], [18, 30, 7], [84, 72, 7]].map(([x, y, r]) => <path key={x} d={sparkle(x, y, r)} fill="#fff" stroke="#2f8fc4" stroke-width="1" />)}</>
  ) },
}

/** 筆のゆれ。毎回同じ形になるよう、決まった値を使う */
const WOBBLE = [0, 1.6, -1.2, 0.8, -1.7, 1.1, -0.6, 1.9, -1.4]
const SPIRAL = `M${Array.from({ length: 58 }, (_, i) => at(2 + i * 0.42 + WOBBLE[i % 9] * 0.12, i / 21, 50, 51)).join('L')}`
const PETALS = Array.from({ length: 9 }, (_, i) => {
  const [from, to] = [i / 9 + 0.02, (i + 1) / 9 + 0.03]
  return `M${at(30 + WOBBLE[i] * 0.5, from)}C${at(47 + WOBBLE[i], from + 0.002)} ${at(47 - WOBBLE[i], to - 0.006)} ${at(30 - WOBBLE[i] * 0.4, to)}`
}).join('')

function FlowerCircle({ gameId }: { gameId: GameId }) {
  return (
    <g fill="none" stroke="#e0231c" stroke-linecap="round" stroke-linejoin="round">
      <path d={PETALS} stroke-width="4.2" /><path d={SPIRAL} stroke-width="4.2" />
      {/* 少しずらして重ね、色鉛筆の筆跡に見せる */}
      <path d={PETALS} stroke="#ff6a5c" stroke-width="1.3" transform="rotate(1.5 50 50) translate(0.6 -0.4)" />
      <path d={SPIRAL} stroke="#ff6a5c" stroke-width="1.3" transform="translate(0.7 -0.5)" />
      <g transform="translate(59 59) scale(0.4)" style={{ '--face': '#fffaf0' }}>
        <circle cx="50" cy="50" r="50" fill="#fffaf0" stroke="#e0231c" stroke-width="5" />
        <g fill="#e0231c" stroke="#e0231c" transform="translate(-10 -10) scale(1.2)">{MOTIFS[gameId]}</g>
      </g>
    </g>
  )
}

export function MedalPicture({ gameId, goal }: { gameId: GameId; goal: Goal }) {
  if (goal === 777) return <svg class="medal-picture" viewBox="0 0 100 100" aria-hidden="true"><FlowerCircle gameId={gameId} /></svg>
  const { rim, face, light, ink, decor } = LOOKS[goal]
  const shape = SHAPES[gameId]
  return (
    <svg class="medal-picture" viewBox="0 0 100 100" aria-hidden="true" style={{ '--face': face }}>
      <path d={shape(46)} fill={rim} /><path d={shape(41)} fill={light} /><path d={shape(38.5)} fill={face} />
      {decor}
      <g fill={ink} stroke={ink} transform="translate(50 50) scale(0.92) translate(-50 -50)">{MOTIFS[gameId]}</g>
      <path d="M22 38a30 30 0 0 1 14-15" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" opacity="0.75" />
    </svg>
  )
}

/** まだ獲得していないメダル */
export const EmptyMedal = ({ gameId }: { gameId: GameId }) => (
  <svg class="medal-picture" viewBox="0 0 100 100" aria-hidden="true">
    <path d={SHAPES[gameId](42)} fill="none" stroke="var(--line)" stroke-width="2.5" stroke-dasharray="5 5" />
  </svg>
)

/** 称号の飾り */
export const TitleRibbon = ({ master }: { master?: boolean }) => (
  <svg class="title-ribbon" viewBox="0 0 100 100" aria-hidden="true">
    <path d="M34 58l-10 36 16-8 8 12 8-30zM66 58l10 36-16-8-8 12-8-30z" fill={master ? '#7a3fb0' : '#c4231b'} />
    <path d={polygon(Array.from({ length: 32 }, (_, i) => at(i % 2 ? 33 : 39, i / 32, 50, 42)))} fill="#b07a08" />
    <circle cx="50" cy="42" r="29" fill="#f6c93a" /><path d={star(50, 42, master ? 24 : 19)} fill="#fff" stroke="#b07a08" stroke-width="2" />
  </svg>
)
