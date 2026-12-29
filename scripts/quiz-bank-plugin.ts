import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { toBank } from '../src/quiz/bank.ts'

const ROOT = fileURLToPath(new URL('../quiz-data/', import.meta.url))
const read = (folder: string) => readdirSync(ROOT + folder).filter((name) => name.endsWith('.json')).sort()
  .map((name) => ({ name, path: `${ROOT}${folder}/${name}`, text: readFileSync(`${ROOT}${folder}/${name}`, 'utf8') }))

/** quiz-data の問題ファイルから作る問題集 */
export const loadBank = () => toBank(read('questions'), read('samples'))

/** 問題集を、ゲーム本体とは別のファイルとして読み込めるようにする。問題に誤りがあればビルドを止める */
export function quizBankPlugin(): Plugin {
  const id = 'virtual:quiz-bank'
  return {
    name: 'quiz-bank',
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load(source) {
      if (source !== `\0${id}`) return
      for (const { path } of [...read('questions'), ...read('samples')]) this.addWatchFile(path)
      return `export default JSON.parse(${JSON.stringify(JSON.stringify(loadBank()))})`
    },
  }
}
