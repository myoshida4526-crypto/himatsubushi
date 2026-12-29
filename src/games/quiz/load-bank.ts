import { useEffect, useState } from 'preact/hooks'
import type { Bank } from '../../quiz/bank.ts'
import { GENRES } from '../../quiz/validate.ts'
import { store } from '../../storage/app-store.ts'
import { recoverStash } from '../../storage/stash.ts'
import type { GenreChoice } from './engine.ts'

export const genreName = (genre: GenreChoice) => GENRES.find(({ id }) => id === genre)?.name ?? 'ジャンル混合'

/** 問題集はゲーム本体と別のファイルにし、必要になったときに読み込む */
const loadBank = (): Promise<Bank> => import('virtual:quiz-bank').then((module) => module.default)

/** 正式な問題に入れ替わったジャンルの、見本問題の成績を消す。失敗しても、次に開いたときにやり直す */
export async function cleanSamples() {
  try {
    const { questions, sampleGenres } = await loadBank()
    await recoverStash(store, 'quiz')
    await store.dropQuizSamples(GENRES.map(({ id }) => id)
      .filter((id) => !sampleGenres.includes(id) && questions.some((q) => q.genre === id)))
  } catch { /* 見本の成績は別枠なので、残っていても正式な成績には混ざらない */ }
}

export function useBank() {
  const [bank, setBank] = useState<Bank | 'failed'>()
  useEffect(() => {
    cleanSamples().then(loadBank).then(setBank, () => setBank('failed'))
  }, [])
  return bank
}
