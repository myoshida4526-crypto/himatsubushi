import { useEffect, useState } from 'preact/hooks'
import type { Bank } from '../../quiz/bank.ts'
import { GENRES } from '../../quiz/validate.ts'
import type { GenreChoice } from './engine.ts'

export const genreName = (genre: GenreChoice) => GENRES.find(({ id }) => id === genre)?.name ?? 'ジャンル混合'

/** 問題集はゲーム本体と別のファイルにし、クイズを開いたときに読み込む */
export function useBank() {
  const [bank, setBank] = useState<Bank | 'failed'>()
  useEffect(() => {
    import('virtual:quiz-bank').then((module) => setBank(module.default), () => setBank('failed'))
  }, [])
  return bank
}
