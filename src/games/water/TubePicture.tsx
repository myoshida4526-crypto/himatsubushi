import { colorOf } from './colors.ts'
import { TUBE_HEIGHT, TUBE_WIDTH, UNIT, type TubeView } from './pouring.ts'

const HALF = TUBE_WIDTH / 2
const INSIDE = `M${-HALF} 0 V${TUBE_HEIGHT - HALF} A${HALF} ${HALF} 0 0 0 ${HALF} ${TUBE_HEIGHT - HALF} V0 Z`
const GLASS = `M${-HALF - 1.5} 2 V${TUBE_HEIGHT - HALF} A${HALF + 1.5} ${HALF + 1.5} 0 0 0 ${HALF + 1.5} ${TUBE_HEIGHT - HALF} V2`

export const TubeDefs = () => (
  <defs>
    <clipPath id="tube-inside"><path d={INSIDE} /></clipPath>
    <linearGradient id="tube-shine">
      <stop offset="0" stop-color="#fff" stop-opacity="0.5" />
      <stop offset="0.22" stop-color="#fff" stop-opacity="0.1" />
      <stop offset="0.75" stop-color="#fff" stop-opacity="0" />
      <stop offset="1" stop-color="#000" stop-opacity="0.18" />
    </linearGradient>
  </defs>
)

/**
 * ガラスの試験管と中の液体。試験管が傾いても液面は水平のままにする。
 * 上の層から順に、液面より下を塗り重ねる。どの傾きでも、見える量はほぼ変わらない。
 */
export function TubePicture({ view: { x, y, angle, layers, slosh }, corked }: { view: TubeView; corked?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle})`}>
      <path d={INSIDE} fill="rgb(255 255 255 / 0.2)" />
      <g clip-path="url(#tube-inside)">
        {[...layers].reverse().map(({ color, top }, i) => (
          <g key={layers.length - i} transform={`translate(0 ${TUBE_HEIGHT - top * UNIT}) rotate(${slosh - angle})`}>
            <rect x="-300" width="600" height="400" fill={colorOf(color).fill} />
            {i === 0 && <rect x="-300" width="600" height="3.5" fill="#fff" opacity="0.45" />}
          </g>
        ))}
      </g>
      <path d={INSIDE} fill="url(#tube-shine)" />
      <rect x={-HALF + 5} y="14" width="4" height={TUBE_HEIGHT - 44} rx="2" fill="#fff" opacity="0.55" />
      <path d={GLASS} fill="none" stroke="#eaf6fb" stroke-opacity="0.9" stroke-width="3" />
      <rect x={-HALF - 5} y="-2" width={TUBE_WIDTH + 10} height="6" rx="3" fill="#f2fafd" stroke="#9fb4bd" stroke-width="0.8" />
      {corked && (
        <g class="cork">
          <path d={`M${-HALF + 1} -13 H${HALF - 1} L${HALF - 4} 9 H${-HALF + 4} Z`} fill="#c99a5f" stroke="#8d6434" stroke-width="1.5" />
          <path d="M-10 -7 h5 M2 -9 h6 M-4 -1 h6 M8 -2 h3" stroke="#8d6434" stroke-width="2" stroke-linecap="round" />
        </g>
      )}
    </g>
  )
}
