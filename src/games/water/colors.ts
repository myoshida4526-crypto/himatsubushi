/** 液体の色。番号は途中経過に保存されるため、公開後は並びを変えない */
export const COLORS: readonly { name: string; fill: string }[] = [
  { name: '赤', fill: '#e5322d' }, { name: '青', fill: '#1f5fe0' }, { name: '黄', fill: '#ffd91f' },
  { name: '緑', fill: '#17a04a' }, { name: '紫', fill: '#8b35d0' }, { name: '橙', fill: '#ff8a14' },
  { name: '水色', fill: '#55d3f5' }, { name: '桃', fill: '#ff80c0' }, { name: '白', fill: '#f7f7f2' },
  { name: '黒', fill: '#343a46' },
]
export const colorOf = (color: number) => COLORS[color - 1]
