// 復元するファイルの中身が、このアプリで扱える形かを確かめる。
import { KINDS, cellsOf, rangeOf, type Lot } from '../games/parking/lot.ts'
import { COLORS as CAR_COLORS } from '../games/parking/generator.ts'
import { COURSES } from '../games/quiz/engine.ts'
import { LEVELS } from '../games/sudoku/generator.ts'
import { SIZES, conflicts, type Size } from '../games/sudoku/board.ts'
import { COLORS } from '../games/water/colors.ts'
import { MAX_ADDED } from '../games/water/state.ts'
import { CAPACITY } from '../games/water/tubes.ts'
import { STATE_FORMATS, type GameId } from '../games.ts'
import { GOALS } from '../medals/medals.ts'
import { GENRES, isSample } from '../quiz/validate.ts'

type Loose = Record<string, unknown>
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const isInt = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max
const isCount = (v: unknown): v is number => isInt(v, 0, Number.MAX_SAFE_INTEGER)
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean'
const isList = <T>(v: unknown, ok: (item: unknown) => item is T, length?: number): v is T[] =>
  Array.isArray(v) && (length === undefined || v.length === length) && v.every(ok)
/** すべての項目が、決められた名前と正しい値を持つ */
const isTable = (v: unknown, name: (key: string) => boolean, ok: (value: unknown) => boolean): v is Loose =>
  isObject(v) && Object.entries(v).every(([key, value]) => name(key) && ok(value))
const sum = (v: Loose) => Object.values(v as Record<string, number>).reduce((a, b) => a + b, 0)

const genres: readonly string[] = GENRES.map(({ id }) => id)
export const VARIANTS: Record<GameId, readonly string[]> = {
  sudoku: SIZES.flatMap((size) => LEVELS.map((level) => `${size}-${level}`)),
  parking: ['easy', 'normal', 'hard'],
  'water-sort': ['easy', 'normal', 'hard'],
  quiz: ['mix', ...genres].flatMap((genre) => COURSES.map(({ id }) => `${genre}:${id}`)),
}

function isSudoku(s: Loose) {
  if (!SIZES.includes(s.size as Size)) return false
  const size = s.size as Size
  const cells = size * size
  const isDigit = (v: unknown): v is number => isInt(v, 0, size)
  const isMemo = (v: unknown): v is number => isInt(v, 0, 2 ** size - 1)
  if (!isList(s.solution, isDigit, cells) || !isList(s.givens, isDigit, cells) || !isList(s.values, isDigit, cells)) return false
  const { solution, givens, values } = s as { solution: number[]; givens: number[]; values: number[] }
  return solution.every((v) => v) && !conflicts(size, solution).size
    && givens.every((v, i) => !v || (v === solution[i] && v === values[i]))
    && isList(s.memos, isMemo, cells) && isList(s.hinted, isBoolean, cells)
    && isList(s.history, (h): h is Loose => isObject(h) && isInt(h.cell, 0, cells - 1) && !givens[h.cell]
      && isDigit(h.value) && isMemo(h.memo) && isBoolean(h.hinted))
    && (s.revealed === undefined || isBoolean(s.revealed))
}

function isParking(s: Loose) {
  const { lot, history } = s
  if (!isObject(lot) || !isInt(lot.size, 4, 6)) return false
  const { size } = lot
  const isCar = (c: unknown): c is Lot['cars'][number] => isObject(c) && isInt(c.line, 0, size - 1) && isInt(c.length, 2, 3)
    && isBoolean(c.vertical) && isBoolean(c.flipped) && KINDS.some((kind) => kind === c.kind)
    && ['red', ...CAR_COLORS].some((color) => color === c.color)
  if (!isList(lot.cars, isCar) || !lot.cars.length || lot.cars[0].vertical) return false
  const checked: Lot = { size, cars: lot.cars }
  if (!isList(s.positions, (v): v is number => isInt(v, 0, size - 2), lot.cars.length)) return false
  let positions = s.positions
  if (checked.cars.some((car, i) => positions[i] + car.length > size)) return false
  const cells = checked.cars.flatMap((_, i) => cellsOf(checked, positions, i))
  if (new Set(cells).size !== cells.length || !Array.isArray(history)) return false
  // 元に戻す操作を、最初までたどれるか
  return history.toReversed().every((h: unknown) => {
    if (!isObject(h) || !isInt(h.car, 0, checked.cars.length - 1)) return false
    const [min, max] = rangeOf(checked, positions, h.car)
    if (!isInt(h.from, min, max) || h.from === positions[h.car]) return false
    positions = positions.with(h.car, h.from)
    return true
  })
}

function isWater(s: Loose) {
  const isColor = (v: unknown): v is number => isInt(v, 1, COLORS.length)
  const isTube = (v: unknown): v is number[] => isList(v, isColor) && v.length <= CAPACITY
  if (!isList(s.tubes, isTube) || s.tubes.length > COLORS.length + 2 + MAX_ADDED || !isInt(s.added, 0, MAX_ADDED)) return false
  let tubes = s.tubes
  let { added } = s as { added: number }
  const liquid = tubes.flat()
  if (!liquid.length || COLORS.some((_, i) => ![0, CAPACITY].includes(liquid.filter((c) => c === i + 1).length))) return false
  return Array.isArray(s.history) && s.history.toReversed().every((h: unknown) => {
    if (h === 'add') {
      if (!added-- || tubes.at(-1)?.length !== 0) return false
      tubes = tubes.slice(0, -1)
      return true
    }
    if (!isObject(h) || !isInt(h.from, 0, tubes.length - 1) || !isInt(h.to, 0, tubes.length - 1) || h.from === h.to) return false
    const [source, target] = [tubes[h.to], tubes[h.from]]
    if (!isInt(h.count, 1, Math.min(source.length, CAPACITY - target.length))) return false
    const moved = source.slice(-h.count)
    if (moved.some((c) => c !== moved[0])) return false
    tubes = tubes.with(h.to, source.slice(0, -h.count)).with(h.from, [...target, ...moved])
    return true
  }) && added === 0
}

const isQuestionId = (v: unknown): v is string => typeof v === 'string' && /-\d{4}$/.test(v) && genres.includes(v.slice(0, -5))
const isOutcome = (v: unknown) => v === 'correct' || v === 'wrong' || v === 'skipped'

function isQuiz(s: Loose) {
  const isAnswer = (a: unknown): a is Loose => isObject(a) && isQuestionId(a.id) && a.genre === a.id.slice(0, -5)
    && isOutcome(a.outcome) && isTime(a.at) && (a.picked === undefined || typeof a.picked === 'string')
  return ['mix', ...genres].includes(s.genre as string) && COURSES.some(({ length }) => length === s.length)
    && isList(s.queue, isQuestionId) && isInt(s.at, 0, s.queue.length - 1)
    && isList(s.order, (v): v is number => isInt(v, 0, 3), 4) && new Set(s.order).size === 4
    && isList(s.answers, isAnswer) && (s.answers.length === s.at || s.answers.length === s.at + 1) && isBoolean(s.finished)
}

const STATES: Record<GameId, (s: Loose) => boolean> = { sudoku: isSudoku, parking: isParking, 'water-sort': isWater, quiz: isQuiz }

export function isSession(gameId: GameId, v: unknown) {
  if (!isObject(v) || v.gameId !== gameId || typeof v.puzzleId !== 'string' || !v.puzzleId || !VARIANTS[gameId].includes(v.variant as string)
    || !isTime(v.playMs) || !isBoolean(v.cleared) || !(v.replay === undefined || isBoolean(v.replay)) || !(v.revealed === undefined || isBoolean(v.revealed))
    || !isInt(v.formatVersion, 1, STATE_FORMATS[gameId])) return false
  // 古い形の途中経過は再開の対象にならないため、中身は確かめない。
  if (v.formatVersion < STATE_FORMATS[gameId]) return true
  return [v.initial, v.state].every((state) => isObject(state) && STATES[gameId](state))
}

/** 正解数・回答数・出題履歴のつじつまが合うか */
const isScore = (correct: unknown, answered: unknown, history: unknown, samples: boolean) =>
  isTable(correct, (g) => genres.includes(g), isCount) && isTable(answered, (g) => genres.includes(g), isCount)
  && Object.entries(correct).every(([g, count]) => (count as number) <= ((answered[g] as number | undefined) ?? 0))
  && isTable(history, (id) => isQuestionId(id) && isSample(id) === samples, (h) => isObject(h) && isInt(h.shown, 1, Number.MAX_SAFE_INTEGER) && isOutcome(h.last) && isTime(h.at))
  && Object.values(history).reduce<number>((total, h) => total + (h as { shown: number }).shown, 0) >= sum(answered)

export function isRecord(gameId: GameId, v: unknown) {
  if (!isObject(v) || !isCount(v.count) || !isTime(v.playMs)) return false
  const names = gameId === 'quiz' ? genres : VARIANTS[gameId]
  if (!isTable(v.byVariant, (key) => names.includes(key), isCount) || sum(v.byVariant) !== v.count) return false
  if (gameId !== 'quiz') return v.quiz === undefined
  const { quiz } = v
  return isObject(quiz) && isScore(v.byVariant, quiz.answered, quiz.history, false)
    && isObject(quiz.samples) && isTime(quiz.samples.playMs)
    && isScore(quiz.samples.correct, quiz.samples.answered, quiz.samples.history, true)
}

export const isMedals = (v: unknown, count: number) =>
  isTable(v, (key) => GOALS.some((goal) => String(goal) === key && goal <= count),
    (medal) => isObject(medal) && isTime(medal.at) && (medal.before === undefined || medal.before === true))

export const isSettings = (v: unknown) =>
  isObject(v) && isBoolean(v.sound) && (v.theme === undefined || v.theme === 'light' || v.theme === 'dark')

export { isObject }
