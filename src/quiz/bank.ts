// 問題ファイル(JSON)から、アプリに収録する問題集を作る。
import { GENRES, validateQuizFiles, type QuizInput } from './validate.ts'

export type GenreId = (typeof GENRES)[number]['id']
export type Question = {
  id: string
  genre: GenreId
  question: string
  choices: readonly string[]
  answer: string
  explanation: string
  /** 正解が時期で変わる問題の基準時点 */
  asOf?: string
}
export type Bank = {
  questions: readonly Question[]
  /** 検証済みの問題がまだなく、見本問題で動かしているジャンル */
  sampleGenres: readonly GenreId[]
}

type Source = Question & { status: 'draft' | 'verified' | 'retired' }

function read(files: QuizInput[], samples: boolean): Source[] {
  const { errors } = validateQuizFiles(files, samples)
  if (errors.length) throw new Error(errors.map(({ where, message }) => `${where}: ${message}`).join('\n'))
  return files.flatMap(({ text }) => {
    const { genre, questions } = JSON.parse(text.replace(/^\uFEFF/, '')) as { genre: GenreId; questions: Source[] }
    return questions.map((q) => ({ ...q, genre }))
  })
}

/** 検証済みの問題だけを収録する。1問もないジャンルは、見本問題で補う。根拠と検証状態は含めない */
export function toBank(files: QuizInput[], sampleFiles: QuizInput[]): Bank {
  const verified = read(files, false).filter(({ status }) => status === 'verified')
  const samples = read(sampleFiles, true)
    .filter(({ genre, status }) => status !== 'retired' && !verified.some((q) => q.genre === genre))
  return {
    questions: [...verified, ...samples].map(({ id, genre, question, choices, answer, explanation, asOf }) =>
      ({ id, genre, question, choices, answer, explanation, ...(asOf ? { asOf } : {}) })),
    sampleGenres: GENRES.map(({ id }) => id).filter((id) => samples.some((q) => q.genre === id)),
  }
}
