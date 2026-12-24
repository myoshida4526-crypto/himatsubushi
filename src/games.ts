export const GAMES = [
  { id: 'sudoku', name: '数独' },
  { id: 'parking', name: '駐車場脱出パズル' },
  { id: 'water-sort', name: 'ウォーターソートパズル' },
  { id: 'quiz', name: 'クイズ' },
] as const

export type GameId = (typeof GAMES)[number]['id']
