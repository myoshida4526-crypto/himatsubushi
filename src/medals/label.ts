import type { GameId } from '../games.ts'
import type { Goal } from './medals.ts'

const done = (gameId: GameId) => (gameId === 'quiz' ? '問正解' : '問クリア')

/** 「初クリア」「10問クリア」「777問正解・花まる」 */
export const goalLabel = (gameId: GameId, goal: Goal) =>
  goal === 1 ? (gameId === 'quiz' ? '初正解' : '初クリア') : `${goal.toLocaleString('ja-JP')}${done(gameId)}`
