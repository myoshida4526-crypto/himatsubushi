// クイズ問題データ(形式 version 1)の検査。形式の説明は docs/quiz-data-format.md。

export const SCHEMA_VERSION = 1
export const TARGET_PER_GENRE = 200
/** この番号より大きいIDは、テスト用の見本問題に使う */
export const LAST_NUMBER = 9000
export const isSample = (id: string) => Number(id.slice(-4)) > LAST_NUMBER
export const LIMITS = { question: 100, choice: 30, explanation: 150 } as const

export const GENRES = [
  { id: 'general', name: '一般雑学' },
  { id: 'japanese-history', name: '日本史' },
  { id: 'world-history', name: '世界史' },
  { id: 'japanese-geography', name: '日本地理' },
  { id: 'world-geography', name: '世界地理' },
  { id: 'kanji', name: '難読漢字' },
  { id: 'showa-heisei', name: '昭和・平成' },
  { id: 'science', name: '科学・自然' },
  { id: 'sports', name: 'スポーツ' },
  { id: 'food', name: '食べ物' },
] as const

const STATUSES = ['draft', 'verified', 'retired'] as const
type Status = (typeof STATUSES)[number]

export type QuizInput = { name: string; text: string }
export type Issue = { code: string; where: string; message: string }
export type Counts = Record<Status, number>
export type QuizReport = { errors: Issue[]; warnings: Issue[]; counts: Record<string, Counts> }

const FIELDS = new Set([
  'id', 'question', 'choices', 'answer', 'explanation', 'status', 'verifiedAt', 'asOf', 'sources',
])
const TIME_WORDS = /現在|最新|今年|昨年|現役|歴代|世界一|日本一/
const SIMILARITY_THRESHOLD = 0.8

type Raw = Record<string, unknown>
type Checked = { where: string; question: string; key: string; quoted: string; grams: Set<string> }

const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)

/** 問題文の比較用。全角半角・大文字小文字・記号・空白の違いを無視する */
const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** 選択肢の比較用。「+」と「-」のように記号だけが違う選択肢は別物として扱う */
const normalizeChoice = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s/g, '')

const isText = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v !== '' && v === v.trim() && [...v].length <= max && !/\p{Cc}/u.test(v)

function isDate(v: unknown): boolean {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v)
}
const isAsOf = (v: unknown) =>
  typeof v === 'string' && (/^\d{4}$/.test(v) || /^\d{4}-(0[1-9]|1[0-2])$/.test(v) || isDate(v))

function isHttpUrl(v: unknown): boolean {
  if (typeof v !== 'string' || !URL.canParse(v)) return false
  return ['http:', 'https:'].includes(new URL(v).protocol)
}
const isSource = (v: unknown) =>
  isObject(v) && isText(v.title, 200) && (v.url === undefined || isHttpUrl(v.url)) &&
  Object.keys(v).every((k) => k === 'title' || k === 'url')

function bigrams(s: string): Set<string> {
  const chars = [...s]
  return new Set(chars.slice(1).map((c, i) => chars[i] + c))
}

function similarity(a: Set<string>, b: Set<string>): number {
  const [small, large] = a.size < b.size ? [a, b] : [b, a]
  if (small.size === 0 || (2 * small.size) / (small.size + large.size) < SIMILARITY_THRESHOLD) return 0
  let shared = 0
  for (const g of small) if (large.has(g)) shared++
  return (2 * shared) / (small.size + large.size)
}

/** samples は見本問題の検査。正式な問題と出題履歴が混ざらないよう、番号の範囲を分ける */
export function validateQuizFiles(files: QuizInput[], samples = false): QuizReport {
  const report: QuizReport = { errors: [], warnings: [], counts: {} }
  const ids = new Map<string, string>()
  const checked: Checked[] = []
  const error = (code: string, where: string, message: string) => { report.errors.push({ code, where, message }) }
  const warn = (code: string, where: string, message: string) => { report.warnings.push({ code, where, message }) }

  for (const file of files) {
    let data: unknown
    try {
      data = JSON.parse(file.text.replace(/^\uFEFF/, ''))
    } catch (e) {
      error('invalid-json', file.name, `JSONとして読めません: ${(e as Error).message}`)
      continue
    }
    const raw = isObject(data) ? data : {}
    const genre = GENRES.find((g) => g.id === raw.genre)?.id
    if (
      raw.schemaVersion !== SCHEMA_VERSION || !genre || file.name !== `${genre}.json` ||
      !Array.isArray(raw.questions) ||
      Object.keys(raw).some((k) => !['schemaVersion', 'genre', 'questions'].includes(k))
    ) {
      error('invalid-file', file.name,
        `ファイル全体の形が不正です(schemaVersion=${SCHEMA_VERSION}、genre、questionsの3項目とし、ファイル名は「ジャンルID.json」)`)
      continue
    }
    const counts = (report.counts[genre] ??= { draft: 0, verified: 0, retired: 0 })
    raw.questions.forEach((q: unknown, index: number) => {
      const position = `${file.name} ${index + 1}問目`
      if (!isObject(q)) return error('invalid-question', position, '問題がオブジェクトではありません')
      checkQuestion(q, genre, typeof q.id === 'string' ? `${position} (${q.id})` : position, counts)
    })
  }

  findSimilar()
  return report

  function checkQuestion(q: Raw, genre: string, where: string, counts: Counts) {
    for (const key of Object.keys(q)) {
      if (!FIELDS.has(key)) error('unknown-field', where, `未知の項目「${key}」があります`)
    }

    if (typeof q.id !== 'string' || !new RegExp(`^${genre}-\\d{4}$`).test(q.id)) {
      error('invalid-id', where, `IDは「${genre}-4桁の数字」とします`)
    } else if (isSample(q.id) !== samples) {
      error('reserved-id', where, samples ? `見本問題の番号は${LAST_NUMBER + 1}〜9999とします` : `番号は0001〜${LAST_NUMBER}とします(${LAST_NUMBER + 1}以降は見本問題用)`)
    } else if (ids.has(q.id)) {
      error('duplicate-id', where, `IDが ${ids.get(q.id)} と重複しています`)
    } else {
      ids.set(q.id, where)
    }

    if (!isText(q.question, LIMITS.question)) {
      error('invalid-text', where, `問題文は1〜${LIMITS.question}字、改行・前後の空白なしとします`)
    }
    if (!isText(q.explanation, LIMITS.explanation)) {
      error('invalid-text', where, `解説は1〜${LIMITS.explanation}字、改行・前後の空白なしとします`)
    }
    checkChoices(q, where)

    const status = STATUSES.find((s) => s === q.status)
    if (status) counts[status]++
    else error('invalid-status', where, `statusは ${STATUSES.join(' / ')} のいずれかとします`)

    if (!Array.isArray(q.sources) || !q.sources.every(isSource)) {
      error('invalid-source', where, 'sourcesは {title, url(任意・http/https)} の配列とします')
    } else if (status === 'verified' && q.sources.length === 0) {
      error('verified-without-source', where, '検証済みの問題には根拠(sources)が1件以上必要です')
    }
    if (q.verifiedAt !== undefined && !isDate(q.verifiedAt)) {
      error('invalid-date', where, 'verifiedAtは実在する日付(YYYY-MM-DD)とします')
    } else if (status === 'verified' && q.verifiedAt === undefined) {
      error('verified-without-date', where, '検証済みの問題には検証日(verifiedAt)が必要です')
    }
    if (q.asOf !== undefined && !isAsOf(q.asOf)) {
      error('invalid-date', where, 'asOfは YYYY、YYYY-MM、YYYY-MM-DD のいずれかとします')
    }

    // 廃止した問題は出題しないので、内容の重複や注意点は調べない。
    if (status === 'retired' || typeof q.question !== 'string') return
    const key = normalize(q.question)
    if (key === '') return
    const same = checked.find((c) => c.key === key)
    if (same) {
      error('duplicate-question', where, `問題文が ${same.where} と重複しています`)
    } else {
      checked.push({
        where, question: q.question, key, grams: bigrams(key),
        quoted: (q.question.match(/[「『].*?[」』]/g) ?? []).join(),
      })
    }

    const answer = typeof q.answer === 'string' ? normalize(q.answer) : ''
    if ([...answer].length >= 2 && key.includes(answer)) {
      warn('answer-in-question', where, `問題文に正解「${q.answer}」が含まれています`)
    }
    if (q.asOf === undefined && TIME_WORDS.test(q.question)) {
      warn('maybe-time-dependent', where, '時期により正解が変わる可能性があります。必要ならasOfを付けてください')
    }
  }

  function checkChoices(q: Raw, where: string) {
    const choices = q.choices
    if (!Array.isArray(choices) || choices.length !== 4) {
      return error('invalid-choices', where, '選択肢は4つの配列とします')
    }
    if (!choices.every((c): c is string => isText(c, LIMITS.choice))) {
      return error('invalid-text', where, `選択肢は1〜${LIMITS.choice}字の文字列、改行・前後の空白なしとします`)
    }
    if (new Set(choices.map(normalizeChoice)).size !== 4) {
      error('duplicate-choice', where, '同じ選択肢があります')
    }
    if (!choices.includes(q.answer as string)) {
      error('answer-not-in-choices', where, '正解(answer)が選択肢のどれとも一致しません')
    }
  }

  function findSimilar() {
    checked.forEach((a, i) => {
      for (let j = 0; j < i; j++) {
        const b = checked[j]
        // 「向日葵」の読み方は? のように、かぎ括弧内だけが違う問題は別の問題とみなす。
        if (a.quoted !== b.quoted) continue
        if (similarity(a.grams, b.grams) >= SIMILARITY_THRESHOLD) {
          warn('similar-question', a.where, `問題文が ${b.where} とよく似ています:「${a.question}」「${b.question}」`)
        }
      }
    })
  }
}
