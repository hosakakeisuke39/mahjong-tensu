# 点数アタック

手牌を見て点数を答える、麻雀の点数計算ゲームです。スマホでもパソコンでも遊べます。

- **タイムアタック**（10問・30問）：解き終わるまでのタイムを競う。間違いと時間切れは+10秒
- **エンドレス**：ライフ3つ。連続正解でメーターを満タンにするとライフ回復
- 難易度は初級・中級・上級・鬼の4段階（出る役・符の複雑さ・1問の制限時間が変わる）
- 連続正解が重なるほど演出が派手になり、役満は専用演出
- プレイ後に1問ずつ、役・符の内訳・計算式の解説を表示

## ルール

雀魂（四人打ち段位戦）準拠。

- 喰いタン・後付けあり／赤ドラ各色1枚／一発・裏ドラ・槓ドラあり
- 切り上げ満貫なし／13翻以上は数え役満
- 四暗刻単騎・国士無双十三面・純正九蓮宝燈・大四喜はダブル役満。役満の複合あり
- 連風牌の雀頭は4符／本場は1本300点

答えは「受け取る合計点」（本場込み・供託は含まない）。

## 開発

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # 点数計算エンジンと問題生成のテスト
npm run crosscheck # 別ライブラリ（riichi）と点数を大量に突き合わせる
```

### 構成

| 場所 | 中身 |
| --- | --- |
| `src/engine/tiles.ts` | 牌の表現 |
| `src/engine/score.ts` | 点数計算エンジン（和了形の分解・役判定・符計算・高点法） |
| `src/engine/generate.ts` | 難易度別の問題生成 |
| `src/App.tsx` | 画面（タイトル・選択・プレイ・結果・解説） |
| `src/sound.ts` | 効果音（Web Audioで合成） |

### 公開

`main` に push すると GitHub Actions がテストして Cloudflare Workers に公開します。
リポジトリの Secrets に `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` が必要です。

## クレジット

牌画像：[FluffyStuff/riichi-mahjong-tiles](https://github.com/FluffyStuff/riichi-mahjong-tiles)（CC0）
