// 使い方: npm run quiz:validate [-- フォルダ]
// 指定したフォルダ(省略時は quiz-data/questions)の全JSONを検査する。エラーがあれば終了コード1。
// フォルダ名が samples のときは、見本問題として番号の範囲を検査する。
import { readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { GENRES, TARGET_PER_GENRE, validateQuizFiles, type Issue } from '../src/quiz/validate.ts'

const dir = process.argv[2] ?? 'quiz-data/questions'
const names = readdirSync(dir).filter((n) => n.endsWith('.json')).sort()
const { errors, warnings, counts } = validateQuizFiles(
  names.map((name) => ({ name, text: readFileSync(join(dir, name), 'utf8') })),
  basename(dir) === 'samples',
)

const print = (label: string, issues: Issue[]) =>
  issues.forEach((i) => console.log(`[${label}] ${i.where}: ${i.message} <${i.code}>`))
print('エラー', errors)
print('警告', warnings)

console.log(`\n検査対象: ${dir} (${names.length}ファイル)`)
for (const { id, name } of GENRES) {
  const c = counts[id] ?? { draft: 0, verified: 0, retired: 0 }
  console.log(`  ${name} (${id}): 検証済み ${c.verified}/${TARGET_PER_GENRE}、下書き ${c.draft}、廃止 ${c.retired}`)
}
console.log(`\nエラー ${errors.length}件、警告 ${warnings.length}件`)
if (names.length === 0) console.log('検査するJSONファイルがありません')
process.exitCode = errors.length > 0 || names.length === 0 ? 1 : 0
