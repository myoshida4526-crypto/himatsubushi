import type { Car, Kind } from './lot.ts'

export const PAINTS: Record<string, { name: string; fill: string }> = {
  red: { name: '赤', fill: '#e02a1f' },
  blue: { name: '青', fill: '#3f8ae0' }, green: { name: '緑', fill: '#3a9a55' },
  yellow: { name: '黄', fill: '#f2c530' }, white: { name: '白', fill: '#f4f4f0' },
  silver: { name: '銀', fill: '#a9b3bc' }, teal: { name: '青緑', fill: '#2fa9a4' },
  purple: { name: '紫', fill: '#8d6bc4' }, navy: { name: '紺', fill: '#3b4f8f' },
  brown: { name: '茶', fill: '#9a7b56' }, lime: { name: '黄緑', fill: '#a5c93d' },
}

const GLASS = '#26323d'
const SHADE = 'rgb(0 0 0 / 0.16)'
const SHINE = 'rgb(255 255 255 / 0.3)'

const Lights = ({ front, back, top, bottom }: { front: number; back: number; top: number; bottom: number }) => (
  <>
    {[top, bottom - 13].map((y) => (
      <g key={y}>
        <rect x={front - 7} y={y} width="7" height="13" rx="3" fill="#fff3b0" />
        <rect x={back} y={y} width="6" height="13" rx="3" fill="#8f1510" />
      </g>
    ))}
  </>
)
const Mirrors = ({ x, top, bottom }: { x: number; top: number; bottom: number }) => (
  <>
    <rect x={x} y={top - 6} width="9" height="8" rx="3" fill={GLASS} />
    <rect x={x} y={bottom - 2} width="9" height="8" rx="3" fill={GLASS} />
  </>
)

/** 真上から見た、右向きの車。1マスを100とする */
const BODIES: Record<Kind, (fill: string) => preact.JSX.Element> = {
  sedan: (fill) => (
    <>
      <Mirrors x={126} top={17} bottom={83} />
      <rect x="9" y="16" width="182" height="68" rx="24" fill={fill} />
      <path d="M148 25 Q176 27 178 50 Q176 73 148 75 Z" fill={SHINE} />
      <path d="M118 23 Q144 25 148 32 V68 Q144 75 118 77 Q126 50 118 23 Z" fill={GLASS} />
      <path d="M52 24 Q34 28 32 36 V64 Q34 72 52 76 Q46 50 52 24 Z" fill={GLASS} />
      <path d="M58 21 H112 L108 26 H62 Z M58 79 H112 L108 74 H62 Z" fill={GLASS} />
      <rect x="58" y="30" width="54" height="40" rx="10" fill={SHINE} />
      <Lights front={189} back={11} top={24} bottom={76} />
    </>
  ),
  kei: (fill) => (
    <>
      <Mirrors x={134} top={21} bottom={79} />
      <rect x="26" y="20" width="148" height="60" rx="15" fill={fill} />
      <path d="M130 27 L152 31 V69 L130 73 Q136 50 130 27 Z" fill={GLASS} />
      <rect x="33" y="29" width="10" height="42" rx="4" fill={GLASS} />
      <rect x="50" y="24" width="74" height="5" rx="2" fill={GLASS} />
      <rect x="50" y="71" width="74" height="5" rx="2" fill={GLASS} />
      <rect x="50" y="34" width="72" height="32" rx="8" fill={SHINE} />
      <path d="M62 40 V60 M110 40 V60" stroke={SHADE} stroke-width="5" stroke-linecap="round" />
      <Lights front={173} back={27} top={25} bottom={75} />
    </>
  ),
  van: (fill) => (
    <>
      <Mirrors x={156} top={13} bottom={87} />
      <rect x="7" y="12" width="186" height="76" rx="14" fill={fill} />
      <path d="M156 20 L177 25 V75 L156 80 Q162 50 156 20 Z" fill={GLASS} />
      <rect x="13" y="24" width="8" height="52" rx="3" fill={GLASS} />
      <path d="M30 18 H82 M92 18 H146 M30 82 H82 M92 82 H146" stroke={GLASS} stroke-width="6" stroke-linecap="round" />
      <path d="M36 34 H144 M36 45 H144 M36 56 H144 M36 67 H144" stroke={SHADE} stroke-width="5" stroke-linecap="round" />
      <Lights front={191} back={8} top={17} bottom={83} />
    </>
  ),
  truck: (fill) => (
    <>
      <rect x="200" y="42" width="30" height="16" fill="#30353a" />
      <Mirrors x={262} top={16} bottom={84} />
      <rect x="222" y="15" width="70" height="70" rx="13" fill={fill} />
      <path d="M260 22 L280 26 V74 L260 78 Q266 50 260 22 Z" fill={GLASS} />
      <rect x="230" y="28" width="24" height="44" rx="7" fill={SHINE} />
      <rect x="8" y="10" width="206" height="80" rx="5" fill="#e6e2d6" />
      <rect x="8" y="10" width="206" height="80" rx="5" fill="none" stroke={fill} stroke-width="7" />
      <path d="M48 18 V82 M88 18 V82 M128 18 V82 M168 18 V82" stroke={SHADE} stroke-width="5" />
      <Lights front={291} back={6} top={20} bottom={80} />
    </>
  ),
  bus: (fill) => (
    <>
      <Mirrors x={272} top={12} bottom={88} />
      <rect x="7" y="11" width="286" height="78" rx="13" fill={fill} />
      <rect x="274" y="20" width="12" height="60" rx="5" fill={GLASS} />
      <path d="M22 17 H262 M22 83 H262" stroke={GLASS} stroke-width="7" stroke-dasharray="32 8" />
      <rect x="20" y="28" width="246" height="44" rx="9" fill={SHINE} />
      <rect x="52" y="35" width="50" height="30" rx="6" fill={SHADE} />
      <rect x="178" y="35" width="50" height="30" rx="6" fill={SHADE} />
      <Lights front={292} back={8} top={16} bottom={84} />
    </>
  ),
}

export const KIND_NAMES: Record<Kind, string> = {
  sedan: '乗用車', kei: '軽自動車', van: 'ワンボックスカー', truck: 'トラック', bus: 'バス',
}

export function CarPicture({ car: { kind, color, length, vertical, flipped } }: { car: Car }) {
  const long = length * 100
  return (
    <svg viewBox={vertical ? `0 0 100 ${long}` : `0 0 ${long} 100`} aria-hidden="true">
      <g transform={vertical ? 'translate(100 0) rotate(90)' : undefined}>
        <g transform={flipped ? `rotate(180 ${long / 2} 50)` : undefined}>{BODIES[kind](PAINTS[color].fill)}</g>
      </g>
    </svg>
  )
}
