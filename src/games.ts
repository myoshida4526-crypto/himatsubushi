export const GAMES = [
  { id: 'sudoku', name: '数独' },
  { id: 'parking', name: '駐車場脱出パズル' },
  { id: 'water-sort', name: 'ウォーターソートパズル' },
  { id: 'quiz', name: 'クイズ' },
] as const

export type GameId = (typeof GAMES)[number]['id']

/** 途中経過の形式番号。状態の形を変えたら増やす。番号が違う途中経過は再開の対象にしない */
export const STATE_FORMATS: Record<GameId, number> = { sudoku: 1, parking: 1, 'water-sort': 1, quiz: 1 }
