# ひまつぶし

スマートフォンで気軽に暇をつぶすためのミニゲーム集(PWA)です。
開発元:マルヨシ技興 / Ver.1.0(開発中)

- 公開URL: https://myoshida4526-crypto.github.io/himatsubushi/
- 無料・広告なし・登録不要。一度読み込めばオフラインで起動できます。

## 文書

| 文書 | 内容 |
| --- | --- |
| [開発仕様書](docs/spec/himatsubushi-v1.0-spec.md) | Ver.1.0の確定仕様(公開用に個人名を置換。改訂は末尾の改訂履歴に記載) |
| [開発計画](docs/plan.md) | 段階と進み具合 |
| [設計判断の記録](docs/decisions.md) | 技術の選定理由、仕様に明記がない点の扱い |
| [クイズ問題データ形式](docs/quiz-data-format.md) | 問題作成・検証の手引き |
| [検証結果](docs/verification/) | 段階ごとの検証記録 |

## 手元で動かす

Node.js 24以上が必要です。

```
npm ci
npx playwright install chromium webkit
npm run dev
```

| コマンド | 内容 |
| --- | --- |
| `npm run check` | 型検査、単体テスト、問題データ検査、ビルド、画面テストをすべて実行 |
| `npm run quiz:validate` | クイズ問題データの検査 |
| `npm run sudoku:verify -- 1000` | 数独を種類ごとに指定数作り、唯一解と難易度を検査 |
| `npm run parking:verify -- 100` | 駐車場脱出を難易度ごとに指定数作り、脱出できることと難易度を検査 |
| `npm run water:verify -- 100` | ウォーターソートを難易度ごとに指定数作り、クリアできることと液体の量を検査 |
| `FINAL_CHECK=1` を付けて `npx playwright test final --project=pc` | 全2,000問の出題と、約1分間の連続プレイを検査(約5分) |
| `npm run icons` | `public/icon.svg` からPNGアイコンを作り直す |
| `npm run build` のあと `npm run preview` | 公開版と同じ状態(オフライン機能を含む)を手元で確認 |

公開済みのURLを検証するときは、環境変数 `E2E_BASE_URL` に公開URLを入れて `npm run test:e2e` を実行します。

## 公開の手順

`main` に反映すると、GitHub Actionsが全検証を行い、合格した場合だけGitHub Pagesへ公開します。
設定は [deploy.yml](.github/workflows/deploy.yml) にあります。
リポジトリ設定の Pages では、公開元を「GitHub Actions」にしておきます。
