import { GAMES, type GameId } from '../games.ts'

/** 到達数。累計クリア数(クイズは正式な問題の累計正解数)で判定する */
export const GOALS = [1, 10, 30, 50, 70, 100, 200, 300, 500, 777, 1000] as const
export type Goal = (typeof GOALS)[number]
export const TITLE_GOAL = 1000

export const TITLES: Record<GameId, string> = {
  sudoku: 'ひまつぶし数独マスター', parking: 'ひまつぶし脱出マスター',
  'water-sort': 'ひまつぶし仕分けマスター', quiz: 'ひまつぶしクイズマスター',
}
export const MASTER_TITLE = 'ひまつぶしパズルマスター'

/** at は獲得した時刻。before は、メダルがなかった版の記録から付けたもので、実際の獲得は at 以前 */
export type Medal = { at: number; before?: true }
export type GameMedals = Record<string, Medal>
export type Medals = Partial<Record<GameId, GameMedals>>
/** 1回の保存で新しく獲得したもの。title はそのゲームの称号、master は総合称号 */
export type Award = { gameId: GameId; goals: Goal[]; title: boolean; master: boolean }

/** まだ持っていない、到達済みのメダル */
export const missing = (owned: GameMedals | undefined, count: number) =>
  GOALS.filter((goal) => goal <= count && !owned?.[goal])

export const grant = (medals: Medals, gameId: GameId, goals: readonly Goal[], medal: Medal): Medals =>
  (goals.length ? { ...medals, [gameId]: { ...medals[gameId], ...Object.fromEntries(goals.map((goal) => [goal, medal])) } } : medals)

/** 総合称号。4部門の称号がそろった、最後の獲得日を返す */
export function masterMedal(medals: Medals): Medal | undefined {
  const titles = GAMES.map(({ id }) => medals[id]?.[TITLE_GOAL])
  if (!titles.every((medal) => medal !== undefined)) return undefined
  return titles.reduce((last, medal) => (medal.at > last.at ? medal : last))
}
