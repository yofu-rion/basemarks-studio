# BaseMarks Studio

IcoMoon アイコンフォントの 各 glyph に対して **位置 / サイズの微調整** を行い、
レーザーカッター向け SVG とアプリ向け JSON / JS の両方を書き出すブラウザ製ツール。

- 完全ローカル動作（ビルド・サーバ不要、`index.html` を開くだけ）
- IcoMoon zip / `selection.json` / WOFF / TTF をそのままドロップして読み込み
- フォントに未収録のマーク（SVG / テキスト / 絵文字）を一時的に試作可能
- 物理単位（mm）付き SVG 出力 — xTool 等のレーザーソフトでサイズが崩れない
- per-mark の `offsetX / offsetY / scale` を JSON / JS にまとめて出力

## 起動

`index.html` をダブルクリックするか、ローカル HTTP サーバ経由で開きます。

```bash
python -m http.server 8000
# → http://localhost:8000/
```

> ローカルファイル (`file://`) でも動作しますが、フォントパックを毎回手動で読み込む必要があります。
> HTTP 経由なら同梱の `selection.json` / `*.woff` を `fetch` で自動ロードできます。

## 使い方

1. **① フォント / マークを用意** — IcoMoon の出力 zip（`selection.json` と WOFF を含む）をドロップ
2. **② 位置とサイズを調整** — マークを選んで、横位置 / 縦位置 / スケールをスライダーで調整
   - チェックボックスは「DL 対象 / 一括リセット対象」の選択
   - 「一括編集」を ON にしている間だけ、スライダー操作がチェック中マーク全てに同期
3. **SVG 書き出し** — 現在マークまたはチェック中マークを物理サイズ付き SVG で出力
4. **③ 調整値の入出力** — `offsetXPct / offsetYPct / scalePct` を JSON / JS にまとめて出力 / 再読込

### 追加マーク（任意）

フォントにまだ入っていないマークを試したいときに使う一時領域：

- SVG ファイル: ドラッグ&ドロップで追加
- テキスト: 入力欄から追加（ベクター `<text>` または単色化ビットマップ）
- 絵文字: 自動で単色化されシルエットとして追加

## 出力フォーマット

### SVG

`viewBox` は「本体（取っ手抜きの背の部分）」基準。マークは per-mark の `offset / scale`
で配置され、フォント glyph はそのまま path として埋め込まれます。

レーザーソフト対策として、デフォルトでは破線の本体枠が同梱されます
（インポート後に枠だけ選んで削除すれば本体サイズが保たれます）。

### JSON

```json
{
  "version": 1,
  "generatedAt": "2026-06-16T12:34:56.789Z",
  "appliesToFont": { "family": "BaseMarks", "version": "1.2" },
  "adjustments": {
    "smile":            { "offsetXPct":  0,   "offsetYPct": -3, "scalePct": 100 },
    "four-leaf-clover": { "offsetXPct":  2.5, "offsetYPct":  0, "scalePct": 110 }
  }
}
```

### JS

```js
window.BaseMarksAdjustments = {
  "smile":            { "offsetXPct":  0,   "offsetYPct": -3, "scalePct": 100 },
  "four-leaf-clover": { "offsetXPct":  2.5, "offsetYPct":  0, "scalePct": 110 }
};
```

値の意味：

| key | 範囲 | 意味 |
|---|---|---|
| `offsetXPct` / `offsetYPct` | -50 〜 +50 | em-box サイズに対する % で中心を平行移動 |
| `scalePct` | 10 〜 200 | em-box サイズに対する倍率（100 = 等倍） |

## 依存

- ブラウザのみ（Chrome / Edge / Safari の最近のバージョンで動作確認）
- [JSZip](https://stuk.github.io/jszip/) — IcoMoon zip 展開用、CDN から自動ロード

## ライセンス

MIT
