import { describe, expect, test } from 'vitest'
import { GENRES, validateQuizFiles, type QuizInput } from '../../src/quiz/validate.ts'

const base = {
  id: 'food-0001',
  question: '一般的な豆腐の主な原料はどれ?',
  choices: ['大豆', '小麦', '米', 'そば'],
  answer: '大豆',
  explanation: '豆腐は大豆から作る豆乳を固めた食品です。',
  status: 'draft',
  sources: [],
}

function file(questions: unknown[], over: Record<string, unknown> = {}, name = 'food.json'): QuizInput {
  return { name, text: JSON.stringify({ schemaVersion: 1, genre: 'food', questions, ...over }) }
}
const codes = (...files: QuizInput[]) => validateQuizFiles(files).errors.map((e) => e.code)
const warnings = (...files: QuizInput[]) => validateQuizFiles(files).warnings.map((e) => e.code)

describe('正常データ', () => {
  test('ジャンルは仕様書の10種', () => {
    expect(GENRES.map((g) => g.name)).toEqual([
      '一般雑学', '日本史', '世界史', '日本地理', '世界地理',
      '難読漢字', '昭和・平成', '科学・自然', 'スポーツ', '食べ物',
    ])
  })

  test('正しい下書きは受理し、状態別に数える', () => {
    const result = validateQuizFiles([file([base])])
    expect(result.errors).toEqual([])
    expect(result.warnings).toEqual([])
    expect(result.counts.food).toEqual({ draft: 1, verified: 0, retired: 0 })
  })

  test('根拠と検証日がある検証済み問題を受理する', () => {
    const verified = {
      ...base,
      status: 'verified',
      verifiedAt: '2026-12-24',
      asOf: '2026-12',
      sources: [{ title: '資料名', url: 'https://example.com/a' }, { title: '辞典名' }],
    }
    expect(codes(file([verified]))).toEqual([])
  })

  test('先頭にBOMがあっても読み込める', () => {
    const f = file([base])
    expect(codes({ ...f, text: '\uFEFF' + f.text })).toEqual([])
  })
})

describe('エラー', () => {
  test('JSONとして読めない', () => {
    expect(codes({ name: 'food.json', text: '{' })).toEqual(['invalid-json'])
  })
  test.each([
    ['nullのファイル', { name: 'food.json', text: 'null' }, 'invalid-file'],
    ['未対応の形式番号', file([], { schemaVersion: 2 }), 'invalid-file'],
    ['未知のジャンル', file([], { genre: 'music' }), 'invalid-file'],
    ['ファイル名とジャンルの不一致', file([], {}, 'sports.json'), 'invalid-file'],
    ['questionsが配列でない', file([], { questions: {} }), 'invalid-file'],
  ])('%s', (_label, input, code) => {
    expect(codes(input as QuizInput)).toEqual([code])
  })

  test.each([
    ['問題がnull', null, 'invalid-question'],
    ['未知の項目', { ...base, awnser: '大豆' }, 'unknown-field'],
    ['IDの書式違い', { ...base, id: 'food-1' }, 'invalid-id'],
    ['別ジャンルのID', { ...base, id: 'sports-0001' }, 'invalid-id'],
    ['問題文が空白だけ', { ...base, question: '　' }, 'invalid-text'],
    ['前後に空白がある', { ...base, explanation: base.explanation + ' ' }, 'invalid-text'],
    ['改行を含む', { ...base, question: '一行目\n二行目' }, 'invalid-text'],
    ['問題文が100字超', { ...base, question: 'あ'.repeat(101) }, 'invalid-text'],
    ['選択肢が30字超', { ...base, choices: ['大豆', 'い'.repeat(31), '米', 'そば'] }, 'invalid-text'],
    ['解説が150字超', { ...base, explanation: 'あ'.repeat(151) }, 'invalid-text'],
    ['選択肢が3つ', { ...base, choices: ['大豆', '小麦', '米'] }, 'invalid-choices'],
    ['選択肢が配列でない', { ...base, choices: '大豆' }, 'invalid-choices'],
    ['全角半角だけ違う重複選択肢', { ...base, choices: ['大豆', 'ABC', 'ＡＢＣ', '米'] }, 'duplicate-choice'],
    ['正解が選択肢にない', { ...base, answer: 'だいず' }, 'answer-not-in-choices'],
    ['状態が不正', { ...base, status: 'ok' }, 'invalid-status'],
    ['根拠の形が不正', { ...base, sources: ['資料'] }, 'invalid-source'],
    ['根拠URLがhttpでない', { ...base, sources: [{ title: '資料', url: 'javascript:1' }] }, 'invalid-source'],
    ['存在しない日付', { ...base, verifiedAt: '2026-02-30' }, 'invalid-date'],
    ['基準時点の書式違い', { ...base, asOf: '2026年' }, 'invalid-date'],
  ])('%s', (_label, question, code) => {
    expect(codes(file([question]))).toEqual([code])
  })

  test('検証済みなのに根拠と検証日がない', () => {
    expect(codes(file([{ ...base, status: 'verified' }]))).toEqual([
      'verified-without-source',
      'verified-without-date',
    ])
  })
  test('IDの重複', () => {
    expect(codes(file([base, { ...base, question: 'まったく違う内容の問い' }]))).toEqual(['duplicate-id'])
  })
  test('別ファイルとの問題文の重複を、記号や全角半角の差を無視して検出する', () => {
    const other = file([{ ...base, id: 'general-0001', question: '一般的な豆腐の、主な原料はどれ？' }],
      { genre: 'general' }, 'general.json')
    expect(codes(file([base]), other)).toEqual(['duplicate-question'])
  })
})

describe('警告(人による確認を促す)', () => {
  test('よく似た問題文', () => {
    const similar = { ...base, id: 'food-0002', question: '一般的な豆腐の主な原料は次のどれ?' }
    expect(warnings(file([base, similar]))).toEqual(['similar-question'])
  })
  test('かぎ括弧の中だけが違う漢字の読み問題は、似ているとみなさない', () => {
    const q = (id: string, word: string) => ({ ...base, id, question: `次の漢字「${word}」の正しい読み方はどれでしょう?` })
    expect(warnings(file([q('food-0001', '秋刀魚'), q('food-0002', '太刀魚')]))).toEqual([])
  })
  test('問題文に正解が含まれる', () => {
    expect(warnings(file([{ ...base, question: '大豆から作る豆腐の原料は?' }]))).toEqual(['answer-in-question'])
  })
  test('時期で変わりそうなのに基準時点がない', () => {
    const q = { ...base, question: '現在、豆腐の主な原料は?' }
    expect(warnings(file([q]))).toEqual(['maybe-time-dependent'])
    expect(warnings(file([{ ...q, asOf: '2026-12' }]))).toEqual([])
  })
  test('廃止した問題には警告を出さない', () => {
    expect(warnings(file([{ ...base, status: 'retired', question: '現在、大豆製品は?' }]))).toEqual([])
  })
})

test('見本問題と正式な問題は、IDの番号の範囲を分ける', () => {
  const file = (number: string) => [{ name: 'food.json', text: JSON.stringify({ schemaVersion: 1, genre: 'food', questions: [{
    id: `food-${number}`, question: '問題', choices: ['ア', 'イ', 'ウ', 'エ'], answer: 'ア', explanation: '解説', status: 'draft', sources: [],
  }] }) }]
  const codes = (number: string, samples?: boolean) => validateQuizFiles(file(number), samples).errors.map((e) => e.code)
  expect(codes('0001')).toEqual([])
  expect(codes('9000')).toEqual([])
  expect(codes('9001')).toEqual(['reserved-id'])
  expect(codes('9001', true)).toEqual([])
  expect(codes('9000', true)).toEqual(['reserved-id'])
})
