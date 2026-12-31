// 正しい途中経過を誤って弾くと復元できなくなるため、全種類を無作為に進めて確かめる。
import { expect, test } from 'vitest'
import { loadBank } from '../../scripts/quiz-bank-plugin.ts'
import { createPuzzle as createParking } from '../../src/games/parking/generator.ts'
import { rangeOf } from '../../src/games/parking/lot.ts'
import * as parking from '../../src/games/parking/state.ts'
import { shortestMoves } from '../../src/games/parking/solver.ts'
import { answer, COURSES, finish, newQuiz, next, type GenreChoice } from '../../src/games/quiz/engine.ts'
import { SIZES } from '../../src/games/sudoku/board.ts'
import { createPuzzle as createSudoku, LEVELS } from '../../src/games/sudoku/generator.ts'
import * as sudoku from '../../src/games/sudoku/state.ts'
import { createPuzzle as createWater } from '../../src/games/water/generator.ts'
import * as water from '../../src/games/water/state.ts'
import { STATE_FORMATS, type GameId } from '../../src/games.ts'
import { isSession, VARIANTS } from '../../src/storage/check.ts'

const pick = <T>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)]
const int = (max: number) => Math.floor(Math.random() * max)
const session = (gameId: GameId, variant: string, initial: unknown, state: unknown) =>
  // 保存先やファイルを通した後と同じ形にする
  JSON.parse(JSON.stringify({ gameId, variant, puzzleId: 'p', formatVersion: 1, initial, state, playMs: 1.5, cleared: false }))
const expectValid = (gameId: GameId, variant: string, initial: unknown, state: unknown) => {
  if (!isSession(gameId, session(gameId, variant, initial, state))) throw new Error(`${gameId} ${variant} ${JSON.stringify(state)}`)
}

test('数独:9種類とも、入力・メモ・消去・ヒント・取り消しのどの時点でも受け付ける', () => {
  for (const size of SIZES) for (const level of LEVELS) for (let round = 0; round < 3; round++) {
    const initial = sudoku.newGame(size, createSudoku(size, level))
    let state = initial
    for (let step = 0; step < 80; step++) {
      const [cell, digit] = [int(size * size), 1 + int(size)]
      state = pick([
        () => sudoku.enter(state, cell, digit), () => sudoku.toggleMemo(state, cell, digit), () => sudoku.erase(state, cell),
        () => sudoku.hint(state, cell), () => sudoku.undo(state),
      ])()
      expectValid('sudoku', `${size}-${level}`, initial, state)
    }
    expectValid('sudoku', `${size}-${level}`, initial, sudoku.reveal(state))
  }
})

test('駐車場脱出:3難易度とも、移動と取り消しのどの時点でも受け付ける', async () => {
  for (const level of ['easy', 'normal', 'hard'] as const) for (let round = 0; round < 3; round++) {
    const initial = parking.newGame(await createParking(level))
    expect(shortestMoves(initial.lot, initial.positions)).toBeGreaterThan(0)
    let state = initial
    for (let step = 0; step < 80; step++) {
      const car = int(state.lot.cars.length)
      const [min, max] = rangeOf(state.lot, state.positions, car)
      state = Math.random() < 0.2 ? parking.undo(state) : parking.slide(state, car, min + int(max - min + 1))
      expectValid('parking', level, initial, state)
    }
  }
})

test('ウォーターソート:3難易度とも、注水・追加・取り消しのどの時点でも受け付ける', async () => {
  for (const level of ['easy', 'normal', 'hard'] as const) for (let round = 0; round < 5; round++) {
    const initial = water.newGame(await createWater(level))
    let state = initial
    for (let step = 0; step < 150; step++) {
      const [from, to] = [int(state.tubes.length), int(state.tubes.length)]
      const roll = Math.random()
      state = roll < 0.1 ? water.undo(state) : roll < 0.13 ? water.addTube(state) : water.pour(state, { from, to })
      expectValid('water-sort', level, initial, state)
    }
  }
})

test('クイズ:全ジャンル・全コースとも、回答・スキップ・次へ・終了のどの時点でも受け付ける', () => {
  const bank = loadBank()
  const genres = ['mix', ...new Set(bank.questions.map((q) => q.genre))] as GenreChoice[]
  for (const genre of genres) for (const course of COURSES) {
    const variant = `${genre}:${course.id}`
    const initial = newQuiz(bank, genre, course.length, {})
    let state = initial
    for (let step = 0; step < 25; step++) {
      const { choices } = bank.questions.find((q) => q.id === state.queue[state.at])!
      state = answer(state, bank, pick([...choices, undefined]))
      expectValid('quiz', variant, initial, state)
      if (step === 24 && !course.length) state = finish(state)
      state = next(state, bank)
      expectValid('quiz', variant, initial, state)
    }
  }
})

test('検査で使う難易度・ジャンルの区分名と形式番号は、ゲーム本体の定義と一致する', async () => {
  const definitions = [
    (await import('../../src/games/sudoku/definition.ts')).sudoku,
    (await import('../../src/games/parking/definition.ts')).parking,
    (await import('../../src/games/water/definition.ts')).waterSort,
    (await import('../../src/games/quiz/definition.tsx')).quizDefinition(loadBank(), {} as never),
  ]
  for (const { gameId, variants, formatVersion } of definitions) {
    expect(formatVersion).toBe(STATE_FORMATS[gameId])
    expect([...VARIANTS[gameId]].sort()).toEqual(variants.map(({ id }) => id).sort())
  }
})

test('正解を表示した印は、真偽値だけを受け付ける', () => {
  const initial = sudoku.newGame(4, createSudoku(4, 'easy'))
  const ended = { ...session('sudoku', '4-easy', initial, sudoku.reveal(initial)), cleared: true, revealed: true }
  expect(isSession('sudoku', ended)).toBe(true)
  expect(isSession('sudoku', { ...ended, revealed: 'はい' })).toBe(false)
  expect(isSession('sudoku', { ...ended, state: { ...ended.state, revealed: 1 } })).toBe(false)
})
