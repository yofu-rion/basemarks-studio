/* ============================================================
   BaseMarks SVG プレビュー & 位置調整ツール
   ------------------------------------------------------------
   NFC.html の Canvas レンダリングを再現し、SVG マークの
   位置・サイズをスライダーで調整してから、その変形を
   <g transform="..."> として SVG ファイルに焼き込んで出力する。

   出力される SVG は viewBox を維持するため、IcoMoon 等の
   フォント化ツールに通しても元と同じ枠でフォント化される。
   ============================================================ */
(function () {
    'use strict';

    // ============================================================
    // 1) NFC.html と同じカラーヒューリスティクス
    //    各エントリの `color` は 色1 (body) / 色2 (face) 両方のフォールバック。
    //    `color1` / `color2` を個別指定すると、同じ色名でも 色1 と 色2 で
    //    別の hex コードを当てられる。
    //    例) { keys:['ブラック','黒'], color:'#1a1a1a', color1:'#1a1a1a', color2:'#2c2c2c' }
    // ============================================================
    var SILVER_COLOR = '#C0C0C0';
    var COLOR_HEURISTICS = [
        { keys: ['マットブラック','matte black'],                              color: '#292929' },
        { keys: ['ピンクゴールド','pink gold','rose gold','ローズゴールド'],     color: '#E6B89C' },
        { keys: ['シャンパンゴールド','champagne gold'],                        color: '#E8D7A0' },
        { keys: ['ライトブルー','スカイブルー','水色','light blue','sky blue'], color: '#94EDFF' },
        { keys: ['ネイビー','navy'],                                           color: '#1E3A8A' },
        { keys: ['ブルー','blue','青'],                                        color: '#2563EB' },
        { keys: ['ホワイト','white','白','WH'],                                 color: '#E6E6E6' },
        { keys: ['ブラック','black','黒','BK'],                                 color: '#292929' },
        { keys: ['レッド','red','赤'],                                         color: '#BE1921' },
        { keys: ['ピンク','pink'],                                             color: '#FED2D6' },
        { keys: ['オレンジ','orange'],                                         color: '#F97316' },
        { keys: ['イエロー','yellow','黄色','黄'],                              color: '#FEF69A' },
        { keys: ['カーキ','khaki'],                                            color: '#7A7A3E' },
        { keys: ['グリーン','green','緑'],                                     color: '#1FE04F' },
        { keys: ['パープル','purple','紫'],                                    color: '#C98FF0' },
        { keys: ['ブラウン','brown','茶'],                                     color: '#7C2D12' },
        { keys: ['ベージュ','beige','クリーム','cream','アイボリー'],           color: '#EAEAD1' },
        { keys: ['ゴールド','gold','金'],                                      color: '#D4AF37' },
        { keys: ['シルバー','silver','銀'],                                     color: '#C0C0C0' },
        { keys: ['グレー','gray','grey','グレー','グレイ'],                      color: '#BBBCBF' },
        { keys: ['ウッド','wood','木目','木','natural','ナチュラル'],            color: '#A0703F' },
        { keys: ['透明','クリア','clear','transparent'],                        color: '#C2C2C2' }
    ];
    /* slot: 'body' (= 色1) / 'face' (= 色2) / 省略時は両者フォールバックの color */
    function detectColorFromText(text, slot) {
        if (!text) return null;
        var lower = text.toLowerCase();
        for (var i = 0; i < COLOR_HEURISTICS.length; i++) {
            var h = COLOR_HEURISTICS[i];
            for (var j = 0; j < h.keys.length; j++) {
                var k = h.keys[j];
                var matched = (text.indexOf(k) !== -1) ||
                              (/[a-z]/i.test(k) && lower.indexOf(k.toLowerCase()) !== -1);
                if (matched) {
                    if (slot === 'body') return h.color1 || h.color;
                    if (slot === 'face') return h.color2 || h.color;
                    return h.color;
                }
            }
        }
        return null;
    }

    // ============================================================
    // 3) 状態
    // ============================================================
    var state = {
        currentMarkName: null,
        currentMarkSvgText: null,
        currentMarkViewBox: null,
        currentMarkImage: null,          // 着色済みマークSVGのImage
        currentMarkImageKey: null,

        offsetXPct: 0,
        offsetYPct: 0,
        scalePct: 100,
        // viewBox や SVG変形の概念は廃止 (JSON出力モデルに移行)
        // 互換のため state には残さず、UI/状態とも em-box ベースのみ

        bodyColor: '#1a1a1a',
        // NFC.html では canvasState.variationColor = c2 (面色) で
        // マーク色も同一となるため、ここでも faceColor を兼用する。
        faceColor: '#FFFFFF',

        productImage: null,
        productImageKey: null,

        watermarkImage: null,
        watermarkOn: true,

        bgColor: '#B8B8B8',
        appMarkX: 68,
        appMarkY: 72,
        appMarkSize: 17,
        appMarkOpacity: 0.95,

        // 本体 (productImage) のドロップシャドウ設定
        //   blur/offsetX/offsetY は商品サイズの短辺 (base) に対する % 指定
        productShadowOn:      true,
        productShadowColor:   '#000000',
        productShadowAlpha:   0.3,
        productShadowBlur:    4,
        productShadowOffsetX: 0,
        productShadowOffsetY: 2,

        // 「マーク画像 (SVG) を書き出し」セクションの枠モード
        //   'dashed' | 'solid' | 'cornerMarks' | 'transparent' | 'none'
        //   xTool 等が SVG width/height を無視して中身の bbox にトリミングする対策で、
        //   既定で「破線の外枠」を本体サイズに同梱する。
        exportFrameMode: 'dashed',

        // 書き出し時のマーク色モード
        //   'black' = 黒 #000 で固定 (どのビューアでも視認できる / 推奨)
        //   'face'  = state.faceColor (色2) をそのまま使う (= プレビューと同色)
        // 既定が 'black' なのは、面色 = 白などのとき Explorer のサムネが
        // 「枠だけで中身が見えない」状態になり「パラメータが反映されてない?」と
        // 誤認しやすいため。レーザー加工的にもマーク色は関係ないので黒固定で困らない。
        exportMarkColorMode: 'black',

        // SVG 書き出し時の物理サイズ (mm)。
        //   exportWidthMm  > 0  → <svg width="<W>mm" ...> として出力
        //   exportHeightMm > 0  → <svg ... height="<H>mm"> として出力
        //   exportHeightMm <= 0 → 本体画像 (productImage) のアスペクト比から自動算出
        //   exportWidthMm  <= 0 → 単位なし (viewBox 値そのまま) で出力
        // viewBox 自体も本体アスペクトに合わせて生成するので、長辺=1024 の比例矩形になる。
        exportWidthMm:  35,
        exportHeightMm: 0,

        // FontFace API でフォント本体 (woff/ttf) を登録できたか
        //   true: フォント glyph は ctx.fillText で imported family を直接描画
        //   false: フォント glyph も <svg> path で代替描画 (selection.json から構築)
        // 描画ルートは「マークの出所 (font / svg) ＋ fontReady」で自動分岐
        // (旧 useFontRender トグルは廃止)
        fontReady: false,

        // フォントパック (IcoMoon zip / selection.json / woff からインポート)
        //   ・glyphs: iconKey -> { name, unicode, width(=horiz-adv-x), paths, attrs }
        //   ・cssPrefix: "icon-" 等 (NFC.html の class 名と整合させるため)
        //   ・family: 動的に @font-face で登録した family 名
        //   ・unitsPerEm: 1024 (em 高さ。selection.json の height)
        //   ・version: "1.2" 等 (表示用)
        //   全マーク (Canvas プレビュー / マーク一覧 / SVG 出力) はここを起点に行う。
        fontPack: {
            loaded: false,
            family: null,
            version: null,
            cssPrefix: 'icon-',
            unitsPerEm: 1024,
            woffDataUrl: null,
            glyphs: {}     // name -> {name, unicode, width, paths:[...], attrs:[...]}
        },

        // 「追加マーク」(フォントに無いSVG / テキスト / 絵文字)。挿入順を保持。
        //   name -> svgText (元と同じ。フォントパックと共存する別ストア)
        uploadedMarks: {},
        // マークごとの「位置・サイズ調整」を保存
        //   { [markName]: { offsetXPct, offsetYPct, scalePct } }
        adjustments: {},
        // 一括編集の対象としてチェック中のマーク (object をSet代わりに使用)
        //   { [markName]: true }
        // ※ チェックは「ダウンロード対象などのマーク選択」を意味する。
        //   スライダー操作で複数マークに同時反映するには batchEditMode を ON にする。
        selectedMarks: {},

        // 一括編集モード: ON の間だけ、スライダー操作が「チェック中マーク全て」に
        // 同期される (= saveCurrentAdjustment が伝搬する)。
        // OFF (既定) では、チェックは単なる選択状態。ユーザが意図せず複数マークの値を
        // 変えてしまうのを防ぐ。
        batchEditMode: false
    };

    // ============================================================
    // 4) DOM 取得
    // ============================================================
    var $ = function (id) { return document.getElementById(id); };
    var canvas         = $('previewCanvas');
    var hintEl         = $('previewHint');
    var dropZone       = $('dropZone');
    var fileInput      = $('fileInput');
    var fileBtn        = $('fileBtn');
    var fontPackZone   = $('fontPackZone');
    var fontPackInput  = $('fontPackInput');
    var fontPackBtn    = $('fontPackBtn');
    var fontPackStatusEl = $('fontPackStatus');
    var markListEl     = $('markList');
    var markSearchEl   = $('markSearch');
    var markCountEl    = $('markCount');
    var selectedNameEl = $('selectedMarkName');
    var selectedVbEl   = $('selectedViewbox');

    var sliderRefs = [
        { range: 'markOffsetX',           num: 'markOffsetXNum',           key: 'offsetXPct',           affectsOutput: true  },
        { range: 'markOffsetY',           num: 'markOffsetYNum',           key: 'offsetYPct',           affectsOutput: true  },
        { range: 'markScale',             num: 'markScaleNum',             key: 'scalePct',             affectsOutput: true  },
        { range: 'appMarkX',              num: 'appMarkXNum',              key: 'appMarkX',             affectsOutput: false },
        { range: 'appMarkY',              num: 'appMarkYNum',              key: 'appMarkY',             affectsOutput: false },
        { range: 'appMarkSize',           num: 'appMarkSizeNum',           key: 'appMarkSize',          affectsOutput: false },
        { range: 'appMarkOpacity',        num: 'appMarkOpacityNum',        key: 'appMarkOpacity',       affectsOutput: false },
        { range: 'productShadowBlur',     num: 'productShadowBlurNum',     key: 'productShadowBlur',    affectsOutput: false },
        { range: 'productShadowOffsetX',  num: 'productShadowOffsetXNum',  key: 'productShadowOffsetX', affectsOutput: false },
        { range: 'productShadowOffsetY',  num: 'productShadowOffsetYNum',  key: 'productShadowOffsetY', affectsOutput: false }
    ];

    // ============================================================
    // 5) 商品 SVG (NFC.html productSvgTemplate と同等)
    // ============================================================
    var PRODUCT_SVG_TEMPLATE = (function () {
        var el = $('productSvgTemplate');
        return el ? (el.textContent || '') : '';
    })();

    /* 商品 SVG (1024×1024 viewBox) の中で「背 (rounded square, 取っ手を除いた本体部分)」が
       占める矩形。 ユーザは preview 上でこの矩形を「本体」として認識し、マークを背の
       右下などに配置している (取っ手部分にマークが乗ることはない)。
       SVG 書き出し時には この矩形を出力 viewBox にすることで、「プレビュー上で背に対して
       見えている相対位置・サイズ」がそのまま 出力 SVG に反映される。
       (現在の productSvgTemplate のパスデータから割り出した値) */
    var PRODUCT_BACK_BBOX = { x: 65, y: 124, w: 876, h: 875 };

    function ensureProductImage() {
        if (!PRODUCT_SVG_TEMPLATE) return;
        var key = state.bodyColor + '|' + state.faceColor;
        if (state.productImageKey === key && state.productImage) return;
        state.productImageKey = key;
        state.productImage = null;
        var svg = PRODUCT_SVG_TEMPLATE
            .replace(/__BODY_COLOR__/g, state.bodyColor)
            .replace(/__FACE_COLOR__/g, state.faceColor);
        var img = new Image();
        img.onload = function () {
            if (state.productImageKey === key) {
                state.productImage = img;
                render();
            }
        };
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }

    function ensureWatermarkImage() {
        if (state.watermarkImage) { render(); return; }
        var img = new Image();
        img.onload = function () { state.watermarkImage = img; render(); };
        img.onerror = function () {
            console.warn('[preview] watermark image load failed; rendering without watermark');
            state.watermarkImage = null;
            render();
        };
        img.src = './watermark.png';
    }

    // ============================================================
    // 6) マークSVGの色置換とImage化
    // ============================================================
    function applyMarkColor(svgText, color) {
        if (!svgText || !color) return svgText;
        return svgText
            .replace(/fill\s*=\s*(['"])black\1/gi,    'fill="' + color + '"')
            .replace(/fill\s*=\s*(['"])#000000\1/gi,  'fill="' + color + '"')
            .replace(/fill\s*=\s*(['"])#000\1/gi,     'fill="' + color + '"')
            // テキスト/絵文字マーク (PNG埋め込み + <feFlood> による着色) 用
            .replace(/flood-color\s*=\s*(['"])black\1/gi,   'flood-color="' + color + '"')
            .replace(/flood-color\s*=\s*(['"])#000000\1/gi, 'flood-color="' + color + '"')
            .replace(/flood-color\s*=\s*(['"])#000\1/gi,    'flood-color="' + color + '"');
    }

    function ensureMarkImage() {
        if (!state.currentMarkSvgText) { state.currentMarkImage = null; return; }
        // 面色 (色2) をマーク色として使用 (NFC.html と同じ挙動)
        var color = state.faceColor;
        var key = state.currentMarkName + '|' + color;
        if (state.currentMarkImageKey === key && state.currentMarkImage) return;
        state.currentMarkImageKey = key;
        var tinted = applyMarkColor(state.currentMarkSvgText, color);
        var img = new Image();
        img.onload = function () {
            if (state.currentMarkImageKey === key) {
                state.currentMarkImage = img;
                render();
            }
        };
        img.onerror = function () {
            if (state.currentMarkImageKey === key) {
                state.currentMarkImage = null;
                render();
            }
        };
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(tinted);
    }

    // ============================================================
    // 7) SVG解析: viewBox 抽出
    // ============================================================
    function parseSvgViewBox(svgText) {
        if (!svgText) return { x: 0, y: 0, w: 1024, h: 1024 };
        var m = svgText.match(/viewBox\s*=\s*['"]([^'"]+)['"]/);
        if (m) {
            var parts = m[1].split(/[\s,]+/).map(Number);
            if (parts.length >= 4 && parts.every(function (n) { return !isNaN(n); })) {
                return { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
            }
        }
        var wm = svgText.match(/<svg\b[^>]*\bwidth\s*=\s*['"]([\d.]+)/);
        var hm = svgText.match(/<svg\b[^>]*\bheight\s*=\s*['"]([\d.]+)/);
        if (wm && hm) return { x: 0, y: 0, w: parseFloat(wm[1]), h: parseFloat(hm[1]) };
        return { x: 0, y: 0, w: 1024, h: 1024 };
    }

    function loadMarkSvgText(name, callback) {
        // フォントパック由来のマークなら、glyph paths をそのまま SVG にラップして返す
        //   (drawMark の SVG レンダリング fallback で使う / リスト サムネイルでも使う)
        var glyph = getFontGlyph(name);
        if (glyph) {
            callback(buildSvgFromFontGlyph(glyph, '#000000'));
            return;
        }
        if (Object.prototype.hasOwnProperty.call(state.uploadedMarks, name)) {
            callback(state.uploadedMarks[name]);
            return;
        }
        console.error('[preview] mark not found:', name);
        callback(null);
    }

    // ============================================================
    // 7.5) フォントパック (IcoMoon zip) のインポート
    //   ・selection.json から glyph 一覧と path を抽出
    //   ・woff/ttf を FontFace API で動的に登録 → Canvas fillText で描画可能に
    //   ・既存の uploadedMarks (SVG/テキスト) は共存させる
    //   ・マーク一覧 / drawMark / SVG出力 はすべてフォントパックを起点にする
    // ============================================================

    function setFontPackStatus(stateName, detail) {
        if (!fontPackStatusEl) return;
        var badge  = fontPackStatusEl.querySelector('.fontPackStatus__badge');
        var detEl  = fontPackStatusEl.querySelector('.fontPackStatus__detail');
        var labels = { empty: 'フォント未読込', loading: '読込中…', ok: 'フォント読込済', error: '読込失敗' };
        if (badge) {
            badge.setAttribute('data-state', stateName);
            badge.textContent = labels[stateName] || stateName;
        }
        if (detEl) detEl.textContent = detail || '';
    }

    /* IcoMoon selection.json を state.fontPack に取り込む。
       selection.json には以下が含まれているので、ここから単独で完結する:
         - properties.name           : iconKey (= NFC.html の "icon-XXX" の XXX)
         - properties.code           : Unicode コードポイント (10進)
         - icon.paths[]              : SVG <path d="..."> 値 (※ y-down 座標)
         - icon.width                : horiz-adv-x (em-高さに対する幅)
         - icon.attrs[]              : 各 path の追加属性 (ほとんど {})
         - preferences.fontPref.metadata : { fontFamily, majorVersion, minorVersion }
         - preferences.fontPref.prefix   : "icon-" 等の CSS 接頭辞
         - height                        : units-per-em (= 1024) */
    function parseIcoMoonSelection(json) {
        if (!json || !json.icons || !Array.isArray(json.icons)) return null;
        var fontPref = (json.preferences && json.preferences.fontPref) || {};
        var meta     = fontPref.metadata || {};
        var metrics  = fontPref.metrics || {};
        var unitsPerEm = +(metrics.emSize || json.height || 1024);
        var family = meta.fontFamily ||
            (json.metadata && json.metadata.name) ||
            'BaseMarks';
        var version = (meta.majorVersion != null)
            ? (meta.majorVersion + '.' + (meta.minorVersion || 0))
            : null;
        var cssPrefix = fontPref.prefix || 'icon-';

        var glyphs = {};
        json.icons.forEach(function (icon) {
            var props = icon.properties || {};
            var name = props.name;
            var code = props.code;
            if (!name || code == null) return;
            var iconData = icon.icon || {};
            glyphs[name] = {
                name: name,
                unicode: String.fromCharCode(code),
                code: code,
                width: +(iconData.width || unitsPerEm),
                paths: (iconData.paths || []).slice(),
                attrs: (iconData.attrs || []).slice()
            };
        });

        return {
            family: family,
            version: version,
            cssPrefix: cssPrefix,
            unitsPerEm: unitsPerEm,
            glyphs: glyphs
        };
    }

    /* font glyph (selection.json から取り出した paths) を、サムネ表示 / SVG 出力で
       使える形に「単体の <svg>」へラップする。座標系は y-down (= 通常の SVG)、
       viewBox は (0, 0, width, unitsPerEm)。 */
    function buildSvgFromFontGlyph(glyph, color) {
        if (!glyph) return null;
        var unitsPerEm = state.fontPack.unitsPerEm || 1024;
        var w = glyph.width || unitsPerEm;
        var fill = color || '#000000';
        var inner = '';
        for (var i = 0; i < glyph.paths.length; i++) {
            var d = glyph.paths[i];
            var attrs = glyph.attrs[i] || {};
            var attrStr = '';
            // multi-color の場合 attrs.fill が指定されていることがある。
            // 単色運用 (BaseMarks) では基本 {} なので、外側 fill="" を使う。
            for (var k in attrs) {
                if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
                attrStr += ' ' + k + '="' + escapeXml(String(attrs[k])) + '"';
            }
            inner += '<path d="' + escapeXml(d) + '"' + attrStr + '/>';
        }
        // width/height も明示し、<img> の naturalWidth/Height が viewBox と一致するように
        // (canvas の drawImage アスペクト計算が正しく動く)
        return '<svg xmlns="http://www.w3.org/2000/svg" ' +
            'width="' + w + '" height="' + unitsPerEm + '" ' +
            'viewBox="0 0 ' + w + ' ' + unitsPerEm + '" ' +
            'fill="' + fill + '">' +
            inner +
            '</svg>';
    }

    function getFontGlyph(name) {
        if (!name || !state.fontPack.loaded) return null;
        var g = state.fontPack.glyphs[name];
        return g || null;
    }

    /* 動的に @font-face を登録 (FontFace API)。
       既存の同名 family があれば置き換えるため、まず remove してから add。
       登録後は font glyph 系マークが ctx.fillText で実フォント描画される。 */
    function registerFontFace(family, arrayBuffer, format) {
        if (!family || !arrayBuffer || !window.FontFace) return Promise.resolve(false);
        // 既存の同family の FontFace を全て削除
        try {
            var existing = [];
            document.fonts.forEach(function (ff) {
                if (ff.family === family) existing.push(ff);
            });
            existing.forEach(function (ff) {
                try { document.fonts.delete(ff); } catch (e) { /* noop */ }
            });
        } catch (e) { /* noop */ }
        var face = new FontFace(family, arrayBuffer);
        return face.load().then(function (loadedFace) {
            document.fonts.add(loadedFace);
            return true;
        }, function (err) {
            console.error('[preview] FontFace load failed', err);
            return false;
        });
    }

    /* zipバイナリ (ArrayBuffer) を JSZip で展開 → 中身の json/woff を抽出。 */
    function processFontPackZip(arrayBuffer, displayName) {
        if (typeof JSZip === 'undefined') {
            setFontPackStatus('error', 'JSZip が読み込めていません (ネットワーク確認)');
            showToast('JSZip ライブラリの読み込みに失敗しました');
            return;
        }
        setFontPackStatus('loading', (displayName || '') + ' を展開中…');
        JSZip.loadAsync(arrayBuffer).then(function (zip) {
            var jsonFile = null;
            var woffFile = null;
            var ttfFile  = null;
            zip.forEach(function (relPath, file) {
                if (file.dir) return;
                var lower = relPath.toLowerCase();
                if (/selection\.json$/.test(lower) && !jsonFile)        jsonFile = file;
                else if (/\.woff$/.test(lower) && !woffFile)            woffFile = file;
                else if (/\.ttf$/.test(lower)  && !ttfFile)             ttfFile  = file;
            });
            if (!jsonFile) {
                setFontPackStatus('error', 'zip 内に selection.json が見つかりません');
                showToast('zip 内に selection.json がありません');
                return;
            }
            var binFile    = woffFile || ttfFile || null;
            var binFormat  = woffFile ? 'woff' : (ttfFile ? 'truetype' : null);
            var jsonPromise = jsonFile.async('string');
            var binPromise  = binFile ? binFile.async('arraybuffer') : Promise.resolve(null);
            return Promise.all([jsonPromise, binPromise]).then(function (results) {
                applyFontPack(JSON.parse(results[0]), results[1], binFormat, displayName);
            });
        }).catch(function (err) {
            console.error('[preview] zip parse error', err);
            setFontPackStatus('error', 'zip の解析に失敗: ' + (err && err.message || err));
            showToast('zip の解析に失敗しました');
        });
    }

    /* selection.json (text) を解析して取り込む。bin (woff/ttf) は別途必要。 */
    function processFontPackJson(jsonText, binArrayBuffer, binFormat, displayName) {
        try {
            var json = JSON.parse(jsonText);
            applyFontPack(json, binArrayBuffer || null, binFormat || null, displayName);
        } catch (e) {
            console.error('[preview] selection.json parse error', e);
            setFontPackStatus('error', 'selection.json の解析に失敗');
            showToast('selection.json の解析に失敗しました');
        }
    }

    /* font バイナリのみ (woff/ttf 単体) の場合。既存の selection.json を残して family を差し替え。 */
    function processFontPackBinary(arrayBuffer, format, displayName) {
        if (!state.fontPack.loaded) {
            setFontPackStatus('error', 'selection.json が未読込です (zip / json を先にドロップ)');
            showToast('先に selection.json か zip を読み込んでください');
            return;
        }
        var family = state.fontPack.family;
        setFontPackStatus('loading', (displayName || '') + ' を登録中…');
        registerFontFace(family, arrayBuffer, format).then(function (ok) {
            if (ok) {
                showToast('フォント (' + (displayName || family) + ') を登録しました');
                setFontPackStatus('ok', family +
                    (state.fontPack.version ? ' v' + state.fontPack.version : '') +
                    ' (' + Object.keys(state.fontPack.glyphs).length + ' glyphs)');
                state.fontReady = true;
                render();
            } else {
                setFontPackStatus('error', 'フォント登録に失敗');
                showToast('フォント登録に失敗しました');
            }
        });
    }

    function applyFontPack(selectionJson, binArrayBuffer, binFormat, displayName) {
        var parsed = parseIcoMoonSelection(selectionJson);
        if (!parsed) {
            setFontPackStatus('error', 'selection.json の形式が異常です');
            showToast('selection.json の形式が異常です');
            return;
        }
        // 旧フォントパック由来の glyph 名で持っていた adjustments は新パックに残す
        // (キーが同じなら自動マージされる)。互換のため uploadedMarks は触らない。
        state.fontPack = {
            loaded: true,
            family: parsed.family,
            version: parsed.version,
            cssPrefix: parsed.cssPrefix,
            unitsPerEm: parsed.unitsPerEm,
            woffDataUrl: null,
            glyphs: parsed.glyphs
        };

        var glyphCount = Object.keys(parsed.glyphs).length;
        var summary = parsed.family +
            (parsed.version ? ' v' + parsed.version : '') +
            ' (' + glyphCount + ' glyphs)';

        var finalize = function () {
            renderMarkList(markSearchEl.value || '');
            updateBatchDownloadButton();
            updateBatchUI();
            // 既存のマーク選択を維持 (font glyph に同名があれば自動的にそちらが選ばれる)
            if (state.currentMarkName && state.fontPack.glyphs[state.currentMarkName]) {
                selectMark(state.currentMarkName);
            } else if (!state.currentMarkName) {
                // 何も選択されていなければ、一覧の最初を選択
                var first = Object.keys(parsed.glyphs)[0];
                if (first) selectMark(first);
            }
            render();
        };

        if (binArrayBuffer) {
            setFontPackStatus('loading', summary + ' (font 登録中…)');
            registerFontFace(parsed.family, binArrayBuffer, binFormat || 'woff').then(function (ok) {
                state.fontReady = !!ok;
                if (ok) {
                    setFontPackStatus('ok', summary);
                    showToast('フォントパック読込: ' + summary);
                } else {
                    setFontPackStatus('error', 'glyph一覧は取得済み (フォント登録だけ失敗)');
                    showToast('フォント登録に失敗 (glyph描画は path直書きで継続)');
                }
                finalize();
            });
        } else {
            state.fontReady = false;
            setFontPackStatus('ok', summary + ' (フォント本体未登録 / pathで描画)');
            showToast('selection.json を読込: ' + glyphCount + ' glyphs');
            finalize();
        }
    }

    /* drag&drop / file input から渡されたファイル群を分類してフォントパックに取り込む。 */
    function handleFontPackFiles(files) {
        if (!files || !files.length) return;
        var arr = Array.from(files);
        var zip  = arr.find(function (f) { return /\.zip$/i.test(f.name); });
        var json = arr.find(function (f) { return /selection\.json$/i.test(f.name) || /\.json$/i.test(f.name); });
        var woff = arr.find(function (f) { return /\.woff$/i.test(f.name); });
        var ttf  = arr.find(function (f) { return /\.ttf$/i.test(f.name); });

        if (zip) {
            zip.arrayBuffer().then(function (buf) { processFontPackZip(buf, zip.name); });
            return;
        }
        if (json) {
            var binFile = woff || ttf || null;
            var format  = woff ? 'woff' : (ttf ? 'truetype' : null);
            var jsonPromise = json.text();
            var binPromise  = binFile ? binFile.arrayBuffer() : Promise.resolve(null);
            Promise.all([jsonPromise, binPromise]).then(function (rs) {
                processFontPackJson(rs[0], rs[1], format, json.name);
            });
            return;
        }
        if (woff || ttf) {
            var b = woff || ttf;
            var fmt = woff ? 'woff' : 'truetype';
            b.arrayBuffer().then(function (buf) { processFontPackBinary(buf, fmt, b.name); });
            return;
        }
        showToast('対応形式が見つかりません (zip / selection.json / woff / ttf)');
    }

    // ============================================================
    // 8) 読み込み済みマーク一覧の描画
    //   フォントパックの glyph と、追加マーク (uploadedMarks) を統合した一覧。
    //   同名キーが両方に存在する場合は font 側を優先 (= 通常はそうならない)。
    // ============================================================
    function getAllMarkNames() {
        var set = {};
        var ordered = [];
        // フォントパックの glyph を Object.keys 順で先頭に並べる (= 並びは selection.json 順)
        if (state.fontPack && state.fontPack.loaded) {
            Object.keys(state.fontPack.glyphs).forEach(function (n) {
                if (!set[n]) { set[n] = 'font'; ordered.push(n); }
            });
        }
        Object.keys(state.uploadedMarks).forEach(function (n) {
            if (!set[n]) { set[n] = 'svg'; ordered.push(n); }
        });
        return ordered;
    }

    function getMarkSourceType(name) {
        if (state.fontPack && state.fontPack.loaded && state.fontPack.glyphs[name]) return 'font';
        if (Object.prototype.hasOwnProperty.call(state.uploadedMarks, name)) return 'svg';
        return null;
    }

    function getMarkThumbnailSvgText(name) {
        var glyph = getFontGlyph(name);
        if (glyph) return buildSvgFromFontGlyph(glyph, '#000000');
        if (Object.prototype.hasOwnProperty.call(state.uploadedMarks, name)) {
            return state.uploadedMarks[name];
        }
        return null;
    }

    function renderMarkList(filter) {
        var lowerFilter = (filter || '').toLowerCase();
        var allNames = getAllMarkNames();
        var items = allNames.filter(function (name) {
            return !lowerFilter || name.toLowerCase().indexOf(lowerFilter) !== -1;
        });

        markListEl.innerHTML = '';
        markCountEl.textContent =
            allNames.length === 0 ? '―'
            : (items.length === allNames.length ? items.length + ' 件'
                                                : items.length + ' / ' + allNames.length + ' 件');

        var frag = document.createDocumentFragment();
        items.forEach(function (name) {
            var srcType = getMarkSourceType(name); // 'font' | 'svg'
            var div = document.createElement('div');
            div.className = 'markListItem';
            if (name === state.currentMarkName) div.classList.add('is-selected');
            if (isMarkBatchSelected(name))     div.classList.add('is-batch-selected');
            if (srcType === 'svg')             div.classList.add('is-addon');
            div.setAttribute('role', 'option');
            div.setAttribute('data-name', name);
            div.setAttribute('data-source', srcType || '');
            div.setAttribute('title', name + (srcType === 'svg' ? ' (追加マーク)' : ''));

            var check = document.createElement('input');
            check.type = 'checkbox';
            check.className = 'markListItem__check';
            check.checked = isMarkBatchSelected(name);
            check.setAttribute('data-check', name);
            check.setAttribute('aria-label', name + ' を一括編集対象にする');
            check.title = '一括編集対象に追加/解除';

            var img = document.createElement('img');
            img.className = 'markListItem__svg';
            var thumbSvg = getMarkThumbnailSvgText(name);
            if (thumbSvg) {
                img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(thumbSvg);
            }
            img.alt = name;
            img.loading = 'lazy';
            img.onerror = function () { img.style.opacity = 0.3; };

            var label = document.createElement('span');
            label.className = 'markListItem__label';
            label.textContent = name.replace(/\.svg$/i, '');

            // 「削除」ボタンは追加マーク (uploadedMarks 由来) にのみ表示
            // フォントパックの glyph は、font 側に組み込まれているため個別削除不可
            //  (=新しいフォントパックを丸ごとドロップして差し替える方針)
            if (srcType === 'svg') {
                var removeBtn = document.createElement('button');
                removeBtn.type = 'button';
                removeBtn.className = 'markListItem__remove';
                removeBtn.setAttribute('data-remove', name);
                removeBtn.setAttribute('aria-label', name + ' を削除');
                removeBtn.title = '追加マークを削除';
                removeBtn.textContent = '×';
                div.appendChild(check);
                div.appendChild(img);
                div.appendChild(label);
                div.appendChild(removeBtn);
            } else {
                div.appendChild(check);
                div.appendChild(img);
                div.appendChild(label);
            }
            frag.appendChild(div);
        });
        markListEl.appendChild(frag);
    }

    markListEl.addEventListener('click', function (e) {
        var rmBtn = e.target.closest('[data-remove]');
        if (rmBtn) {
            e.stopPropagation();
            removeMark(rmBtn.getAttribute('data-remove'));
            return;
        }
        // チェックボックスはクリック専用ハンドラ (change) で処理する
        if (e.target.classList && e.target.classList.contains('markListItem__check')) {
            e.stopPropagation();
            return;
        }
        var item = e.target.closest('.markListItem');
        if (!item) return;
        selectMark(item.getAttribute('data-name'));
    });

    markListEl.addEventListener('change', function (e) {
        var cb = e.target;
        if (!cb.classList || !cb.classList.contains('markListItem__check')) return;
        var name = cb.getAttribute('data-check');
        setBatchSelection(name, cb.checked);
        // 当該カードの見た目だけ更新 (全描画は重いため)
        var item = cb.closest('.markListItem');
        if (item) item.classList.toggle('is-batch-selected', cb.checked);
    });

    markSearchEl.addEventListener('input', function () {
        renderMarkList(this.value || '');
    });

    function clearCurrentMark() {
        state.currentMarkName = null;
        state.currentMarkSvgText = null;
        state.currentMarkViewBox = null;
        state.currentMarkImage = null;
        state.currentMarkImageKey = null;
        selectedNameEl.textContent = '未選択';
        selectedVbEl.textContent = '―';
        updatePlacedMarkSvgButton();
    }

    // 後方互換のため旧呼び出しを残す: 出力JSON系のボタン有効/無効を更新。
    // 「読み込み中を全てDL」ボタンの件数/有効状態も updateBatchUI 経由で同期する。
    function updateBatchDownloadButton() {
        updateOutputButtons();
        updateJsonOutput();
        updateBatchUI();
    }

    function removeMark(name) {
        if (!Object.prototype.hasOwnProperty.call(state.uploadedMarks, name)) return;
        delete state.uploadedMarks[name];
        delete state.adjustments[name];
        delete state.selectedMarks[name];
        if (state.currentMarkName === name) {
            clearCurrentMark();
            render();
        }
        renderMarkList(markSearchEl.value || '');
        updateBatchDownloadButton();
        updateBatchUI();
    }

    $('clearMarks').addEventListener('click', function () {
        var hasAddon = Object.keys(state.uploadedMarks).length > 0;
        var hasAdj   = Object.keys(state.adjustments).length > 0;
        var hasBatch = Object.keys(state.selectedMarks).length > 0;
        if (!hasAddon && !hasAdj && !hasBatch) return;
        if (!confirm('「追加マーク」と全マークの調整値をクリアしますか？\n' +
                     '(フォントパックは保持されます。差し替えるには別の zip をドロップしてください)')) return;
        state.uploadedMarks = {};
        state.adjustments = {};
        state.selectedMarks = {};
        clearCurrentMark();
        renderMarkList('');
        render();
        updateBatchDownloadButton();
        updateBatchUI();
        showToast('クリアしました (フォントパックは保持)');
    });

    // ============================================================
    // 9) マーク選択
    // ============================================================
    function selectMark(name) {
        // 切り替え前に、現在マークの調整値を保存しておく
        saveCurrentAdjustment();

        loadMarkSvgText(name, function (text) {
            if (!text) {
                showToast('読み込みに失敗しました: ' + name);
                return;
            }
            state.currentMarkName = name;
            state.currentMarkSvgText = text;
            state.currentMarkViewBox = parseSvgViewBox(text);
            state.currentMarkImageKey = null;   // 強制再生成
            ensureMarkImage();

            // このマークに保存されている調整値があれば復元、無ければ初期値
            var adj = state.adjustments[name] || getDefaultAdjustment();
            applyAdjustmentToUI(adj);

            selectedNameEl.textContent = name;
            var vb = state.currentMarkViewBox;
            selectedVbEl.textContent = vb.x + ' ' + vb.y + ' ' + vb.w + ' ' + vb.h;
            renderMarkList(markSearchEl.value || '');

            render();
            updateJsonOutput();
            updatePlacedMarkSvgButton();
        });
    }

    // ============================================================
    // 10) スライダー / 数値入力連動
    // ============================================================
    function bindSliderPair(rangeId, numId, stateKey, affectsOutput) {
        var range = $(rangeId);
        var num   = $(numId);
        function setVal(v, fromRange) {
            v = parseFloat(v);
            if (isNaN(v)) return;
            var min = parseFloat(range.min);
            var max = parseFloat(range.max);
            if (v < min) v = min;
            if (v > max) v = max;
            state[stateKey] = v;
            if (fromRange) num.value = v;
            else           range.value = v;
            render();
            if (affectsOutput) {
                saveCurrentAdjustment();
                updateOutputPreview();
            }
        }
        range.addEventListener('input', function () { setVal(this.value, true); });
        num.addEventListener('input',   function () { setVal(this.value, false); });
        num.addEventListener('change',  function () { setVal(this.value, false); });
    }

    sliderRefs.forEach(function (s) {
        bindSliderPair(s.range, s.num, s.key, s.affectsOutput);
    });

    function setSlider(rangeId, numId, stateKey, v) {
        $(rangeId).value = v;
        $(numId).value   = v;
        state[stateKey]  = v;
    }

    $('resetTransform').addEventListener('click', function () {
        setSlider('markOffsetX', 'markOffsetXNum', 'offsetXPct', 0);
        setSlider('markOffsetY', 'markOffsetYNum', 'offsetYPct', 0);
        setSlider('markScale',   'markScaleNum',   'scalePct',   100);
        // 現在マークのみリセット (一括編集対象には伝搬しない)
        saveCurrentAdjustmentLocal();
        render();
        updateOutputPreview();
        showToast('現在マークの位置・サイズをリセットしました');
    });

    // ============================================================
    // 一括編集 (multi-select) ハンドラ
    // ============================================================
    // 検索フィルタが効いていれば、絞り込まれているマークのみを対象にする
    function getFilteredMarkNames() {
        var all = getAllMarkNames();
        var filter = (markSearchEl.value || '').toLowerCase();
        if (!filter) return all;
        return all.filter(function (n) { return n.toLowerCase().indexOf(filter) !== -1; });
    }

    $('selectAllMarks').addEventListener('click', function () {
        var names = getFilteredMarkNames();
        if (names.length === 0) return;
        names.forEach(function (n) { state.selectedMarks[n] = true; });
        renderMarkList(markSearchEl.value || '');
        updateBatchUI();
        showToast(names.length + ' 件を一括編集対象にしました');
    });

    (function () {
        var cb = $('batchEditMode');
        if (!cb) return;
        cb.checked = !!state.batchEditMode;
        cb.addEventListener('change', function () {
            state.batchEditMode = this.checked;
            // 視覚フィードバック: toolbar 全体に強調クラスを付ける
            var tb = $('batchToolbar');
            if (tb) tb.classList.toggle('is-batchEdit', this.checked);
            if (this.checked) {
                var n = getBatchSelectedNames().length;
                showToast('一括編集モード ON (チェック中 ' + n + ' 件にスライダー同期)');
            } else {
                showToast('一括編集モード OFF (現在マークのみ編集)');
            }
        });
    }());

    $('deselectAllMarks').addEventListener('click', function () {
        var names = getFilteredMarkNames();
        var changed = 0;
        names.forEach(function (n) {
            if (Object.prototype.hasOwnProperty.call(state.selectedMarks, n)) {
                delete state.selectedMarks[n];
                changed++;
            }
        });
        if (changed === 0) return;
        renderMarkList(markSearchEl.value || '');
        updateBatchUI();
        showToast(changed + ' 件の一括編集選択を解除しました');
    });

    $('resetSelectedTransform').addEventListener('click', function () {
        var names = getBatchSelectedNames();
        if (names.length === 0) return;
        if (!confirm(names.length + ' 個のマークの調整値をリセットしますか？')) return;

        var def = getDefaultAdjustment();
        names.forEach(function (name) {
            state.adjustments[name] = {
                offsetXPct: def.offsetXPct,
                offsetYPct: def.offsetYPct,
                scalePct: def.scalePct
            };
        });

        // 現在マークが選択集合に含まれていたら UI も更新
        if (state.currentMarkName && isMarkBatchSelected(state.currentMarkName)) {
            applyAdjustmentToUI(def);
            render();
            updateOutputPreview();
        }
        showToast(names.length + ' 個のマークの調整値をリセットしました');
    });

    $('resetApp').addEventListener('click', function () {
        setSlider('appMarkX',       'appMarkXNum',       'appMarkX',       68);
        setSlider('appMarkY',       'appMarkYNum',       'appMarkY',       72);
        setSlider('appMarkSize',    'appMarkSizeNum',    'appMarkSize',    17);
        setSlider('appMarkOpacity', 'appMarkOpacityNum', 'appMarkOpacity', 0.95);
        $('bgColor').value = '#B8B8B8';        state.bgColor = '#B8B8B8';
        $('watermarkOn').checked = true;       state.watermarkOn = true;
        render();
    });

    /* 本体ドロップシャドウの既定値リセット */
    $('resetProductShadow').addEventListener('click', function () {
        $('productShadowOn').checked = true;   state.productShadowOn = true;
        $('productShadowColor').value     = '#000000';
        $('productShadowColorHex').value  = '#000000';
        $('productShadowColorHex').classList.remove('is-invalid');
        state.productShadowColor          = '#000000';
        $('productShadowAlpha').value     = 0.3;
        state.productShadowAlpha          = 0.3;
        setSlider('productShadowBlur',    'productShadowBlurNum',    'productShadowBlur',    4);
        setSlider('productShadowOffsetX', 'productShadowOffsetXNum', 'productShadowOffsetX', 0);
        setSlider('productShadowOffsetY', 'productShadowOffsetYNum', 'productShadowOffsetY', 2);
        render();
        showToast('本体ドロップシャドウを既定値に戻しました');
    });

    // ============================================================
    // 11) 色入力
    // ============================================================
    /* color picker + hex 入力 + コピーボタン の連動 */
    function setupColorTriple(pickerId, hexId, stateKey, onChange) {
        var picker = $(pickerId);
        var hex    = $(hexId);
        function apply(v) {
            v = String(v || '').trim();
            if (!/^#[0-9a-fA-F]{6}$/.test(v)) {
                hex.classList.add('is-invalid');
                return;
            }
            hex.classList.remove('is-invalid');
            state[stateKey] = v;
            picker.value = v.toLowerCase();
            if (hex.value.toLowerCase() !== v.toLowerCase()) hex.value = v.toUpperCase();
            onChange();
        }
        picker.addEventListener('input', function () { apply(this.value); });
        hex.addEventListener('input',    function () { apply(this.value); });
        hex.addEventListener('blur',     function () { this.value = (state[stateKey] || '').toUpperCase(); });
    }

    setupColorTriple('bodyColor', 'bodyColorHex', 'bodyColor', function () {
        ensureProductImage();
    });
    setupColorTriple('faceColor', 'faceColorHex', 'faceColor', function () {
        // 面色 (色2) = マーク色 (NFC.htmlと同じ): 商品とマーク両方を再描画
        ensureProductImage();
        ensureMarkImage();
    });

    /* hex コピーボタン */
    document.querySelectorAll('.colorRow__copyBtn').forEach(function (btn) {
        btn.addEventListener('click', function () {
            var target = $(this.getAttribute('data-copy-target'));
            if (!target) return;
            var text = target.value;
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(
                    function () { showToast('コピー: ' + text); },
                    function () { fallbackCopy(text); }
                );
            } else {
                fallbackCopy(text);
            }
        });
    });

    $('bgColor').addEventListener('input', function () {
        state.bgColor = this.value;
        render();
    });
    $('watermarkOn').addEventListener('change', function () {
        state.watermarkOn = this.checked;
        render();
    });

    /* 本体ドロップシャドウ: ON/OFF + 色 + alpha */
    $('productShadowOn').addEventListener('change', function () {
        state.productShadowOn = this.checked;
        render();
    });
    setupColorTriple('productShadowColor', 'productShadowColorHex', 'productShadowColor', function () {
        render();
    });
    $('productShadowAlpha').addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (isNaN(v)) v = 0;
        if (v < 0) v = 0;
        if (v > 1) v = 1;
        state.productShadowAlpha = v;
        render();
    });

    /* ============================================================
       「種類」セレクト (色1 / 色2)
       NFC.html の resolveColorsFromVariation と同じ判定を再現するため、
       選択値を「色1キー」「色2キー」として組み立て、色を反映する。
       ============================================================ */
    function buildColorOptions() {
        // COLOR_HEURISTICS の主キー (各エントリ keys[0]) を使う
        var sel1 = $('variationSelect1');
        var sel2 = $('variationSelect2');
        function addOpt(sel, value, label) {
            var opt = document.createElement('option');
            opt.value = value;
            opt.textContent = label;
            sel.appendChild(opt);
        }
        addOpt(sel1, '', '— (指定なし) —');
        addOpt(sel2, '', '— (指定なし) —');
        COLOR_HEURISTICS.forEach(function (h) {
            var key = h.keys[0];
            var label = key + '  (' + h.color.toUpperCase() + ')';
            addOpt(sel1, key, label);
            addOpt(sel2, key, label);
        });
    }
    buildColorOptions();

    function applyVariationSelects() {
        var v1 = $('variationSelect1').value;
        var v2 = $('variationSelect2').value;
        var variationText = '';
        if (v1 && v2) variationText = v1 + '+' + v2;
        else if (v1)  variationText = v1;
        else if (v2)  variationText = v2;

        var resultEl = $('variationResult');
        var resultTextEl = $('variationResultText');
        if (variationText) {
            resultEl.hidden = false;
            resultTextEl.textContent = variationText;
        } else {
            resultEl.hidden = true;
            resultTextEl.textContent = '―';
            return;
        }

        var c1 = v1 ? detectColorFromText(v1, 'body') : null;
        var c2 = v2 ? detectColorFromText(v2, 'face') : null;
        // 片方しか指定がない場合は、もう一方も同じ色名から、ただし反対 slot で引く。
        // これにより color1 / color2 が個別定義されていれば、同じ色名でも別の hex になる。
        if (v1 && !v2) c2 = detectColorFromText(v1, 'face');
        if (v2 && !v1) c1 = detectColorFromText(v2, 'body');

        if (c1) {
            state.bodyColor = c1;
            $('bodyColor').value = c1.toLowerCase();
            $('bodyColorHex').value = c1.toUpperCase();
            $('bodyColorHex').classList.remove('is-invalid');
        }
        if (c2) {
            state.faceColor = c2;
            $('faceColor').value = c2.toLowerCase();
            $('faceColorHex').value = c2.toUpperCase();
            $('faceColorHex').classList.remove('is-invalid');
            ensureMarkImage();
        }
        ensureProductImage();
    }
    $('variationSelect1').addEventListener('change', applyVariationSelects);
    $('variationSelect2').addEventListener('change', applyVariationSelects);

    // ============================================================
    // 12) ファイルアップロード
    // ============================================================
    fileBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        fileInput.click();
    });
    dropZone.addEventListener('click', function () { fileInput.click(); });
    dropZone.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
        dropZone.addEventListener(ev, function (e) {
            e.preventDefault();
            e.stopPropagation();
            dropZone.classList.add('is-dragOver');
        });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
        dropZone.addEventListener(ev, function (e) {
            e.preventDefault();
            e.stopPropagation();
            dropZone.classList.remove('is-dragOver');
        });
    });
    dropZone.addEventListener('drop', function (e) {
        var files = e.dataTransfer && e.dataTransfer.files;
        if (files && files.length) handleFiles(files);
    });
    fileInput.addEventListener('change', function () {
        if (this.files && this.files.length) handleFiles(this.files);
        this.value = '';
    });

    /* ----- フォントパック (IcoMoon zip / json / woff) のドロップ ----- */
    if (fontPackBtn) {
        fontPackBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            fontPackInput.click();
        });
    }
    if (fontPackZone) {
        fontPackZone.addEventListener('click', function (e) {
            // 内側のボタンクリックの場合は input.click() を二重発火しないよう除外
            if (e.target.closest && e.target.closest('.dropZone__btn')) return;
            fontPackInput.click();
        });
        fontPackZone.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fontPackInput.click();
            }
        });
        ['dragenter', 'dragover'].forEach(function (ev) {
            fontPackZone.addEventListener(ev, function (e) {
                e.preventDefault();
                e.stopPropagation();
                fontPackZone.classList.add('is-dragOver');
            });
        });
        ['dragleave', 'drop'].forEach(function (ev) {
            fontPackZone.addEventListener(ev, function (e) {
                e.preventDefault();
                e.stopPropagation();
                fontPackZone.classList.remove('is-dragOver');
            });
        });
        fontPackZone.addEventListener('drop', function (e) {
            var files = e.dataTransfer && e.dataTransfer.files;
            if (files && files.length) handleFontPackFiles(files);
        });
    }
    if (fontPackInput) {
        fontPackInput.addEventListener('change', function () {
            if (this.files && this.files.length) handleFontPackFiles(this.files);
            this.value = '';
        });
    }

    function handleFiles(files) {
        var firstName = null;
        var pending = 0;
        var validFiles = [];
        for (var i = 0; i < files.length; i++) {
            var f = files[i];
            if (/\.svg$/i.test(f.name) || f.type === 'image/svg+xml') {
                validFiles.push(f);
            }
        }
        if (!validFiles.length) {
            showToast('SVGファイルが見つかりません');
            return;
        }
        validFiles.forEach(function (file) {
            pending++;
            var fr = new FileReader();
            fr.onload = function () {
                var text = String(fr.result || '');
                state.uploadedMarks[file.name] = text;
                if (!firstName) firstName = file.name;
                pending--;
                if (pending === 0) {
                    renderMarkList(markSearchEl.value || '');
                    updateBatchDownloadButton();
                    if (firstName) selectMark(firstName);
                    showToast(validFiles.length + ' 個のSVGを読み込みました');
                }
            };
            fr.readAsText(file);
        });
    }

    // ============================================================
    // 12.5) テキスト / 絵文字 → SVG マーク化
    // ============================================================
    /* 絵文字を含むかの簡易判定。
       BMP外の絵文字はサロゲートペア (U+D83C-D83E + low surrogate) なのでそれを検出。
       BMP内の記号 (U+2600-27BF, U+2300-23FF など) も含める。 */
    function containsEmoji(s) {
        if (!s) return false;
        if (/[\uD83C-\uDBFF][\uDC00-\uDFFF]/.test(s)) return true;             // surrogate pair (BMP外絵文字)
        if (/[\u2600-\u27BF\u2300-\u23FF\u2B00-\u2BFF\uFE0F\u200D]/.test(s)) return true; // 記号 + VS16/ZWJ
        return false;
    }

    function escapeXml(s) {
        return String(s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
    }

    function uniqueMarkName(base) {
        if (!Object.prototype.hasOwnProperty.call(state.uploadedMarks, base)) return base;
        var stem = base.replace(/\.svg$/i, '');
        var i = 2;
        while (Object.prototype.hasOwnProperty.call(state.uploadedMarks, stem + ' (' + i + ').svg')) {
            i++;
        }
        return stem + ' (' + i + ').svg';
    }

    function measureTextOnCanvas(text, fontSpec) {
        var c = document.createElement('canvas');
        var ctx = c.getContext('2d');
        ctx.font = fontSpec;
        ctx.textBaseline = 'alphabetic';
        var m = ctx.measureText(text);
        var fontPx = parseFloat(fontSpec) || 256;
        var asc = (typeof m.actualBoundingBoxAscent  === 'number') ? m.actualBoundingBoxAscent  : fontPx * 0.8;
        var dsc = (typeof m.actualBoundingBoxDescent === 'number') ? m.actualBoundingBoxDescent : fontPx * 0.2;
        var lft = (typeof m.actualBoundingBoxLeft   === 'number') ? m.actualBoundingBoxLeft   : 0;
        var rgt = (typeof m.actualBoundingBoxRight  === 'number') ? m.actualBoundingBoxRight  : m.width;
        return {
            width:  Math.max(1, Math.ceil(lft + rgt)),
            height: Math.max(1, Math.ceil(asc + dsc)),
            ascent: asc,
            descent: dsc,
            left:   lft
        };
    }

    /* ベクター版: SVG <text> 要素として生成。元色="black" → applyMarkColor で動的着色可。
       「フォントで描画」OFF の素描画ルートで使われる。色付き絵文字には不向き(色がそのまま出る)。 */
    function buildTextMarkSvgVector(text, fontFamily, bold) {
        var fontPx = 256;
        var fontSpec = (bold ? 'bold ' : '') + fontPx + 'px ' + fontFamily;
        var b = measureTextOnCanvas(text, fontSpec);
        var pad = Math.max(8, Math.round(Math.max(b.width, b.height) * 0.06));
        var W = b.width  + pad * 2;
        var H = b.height + pad * 2;
        // baseline 基準: y = 上pad + ascent
        var x = pad + b.left;
        var y = pad + b.ascent;
        var safeText = escapeXml(text);
        var safeFont = escapeXml(fontFamily);
        return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '">' +
            '<text x="' + x + '" y="' + y + '" ' +
            'font-family="' + safeFont + '" ' +
            'font-size="' + fontPx + '" ' +
            (bold ? 'font-weight="bold" ' : '') +
            'fill="black" xml:space="preserve">' +
            safeText + '</text></svg>';
    }

    /* ビットマップ版: Canvas で描画 → source-atop で黒シルエットに変換 → PNG として <image> で埋め込み。
       <feFlood flood-color="black"> + feComposite で着色するため、applyMarkColor で動的に色が変わる。
       色付き絵文字を強制的に単色化したい場合や、フォントが見つからない環境向け。 */
    function buildTextMarkSvgBitmap(text, fontFamily, bold) {
        var fontPx = 256;
        var fontSpec = (bold ? 'bold ' : '') + fontPx + 'px ' + fontFamily;
        var b = measureTextOnCanvas(text, fontSpec);
        var pad = Math.max(8, Math.round(Math.max(b.width, b.height) * 0.08));
        var W = b.width  + pad * 2;
        var H = b.height + pad * 2;

        var c = document.createElement('canvas');
        c.width = W; c.height = H;
        var ctx = c.getContext('2d');
        ctx.font = fontSpec;
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = '#000000';
        ctx.fillText(text, pad + b.left, pad + b.ascent);

        // alpha を保ちつつ全ピクセルを黒で塗り直す → 単色シルエット化
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'source-over';

        var pngDataUri;
        try {
            pngDataUri = c.toDataURL('image/png');
        } catch (e) {
            return null;
        }

        return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '">' +
            '<defs>' +
            '<filter id="tint" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">' +
            '<feFlood flood-color="black"/>' +
            '<feComposite in2="SourceGraphic" operator="in"/>' +
            '</filter>' +
            '</defs>' +
            '<image x="0" y="0" width="' + W + '" height="' + H + '" ' +
            'preserveAspectRatio="none" filter="url(#tint)" ' +
            'href="' + pngDataUri + '"/>' +
            '</svg>';
    }

    function addTextMark() {
        var input    = $('textMarkInput');
        var fontSel  = $('textMarkFont');
        var boldChk  = $('textMarkBold');
        var bmpChk   = $('textMarkBitmap');
        if (!input) return;

        var text = (input.value || '').trim();
        if (!text) { showToast('テキストを入力してください'); return; }

        var fontFamily = fontSel ? fontSel.value : 'sans-serif';
        var bold       = !!(boldChk && boldChk.checked);
        var forceBmp   = !!(bmpChk  && bmpChk.checked);
        var hasEmoji   = containsEmoji(text);
        var useBitmap  = forceBmp || hasEmoji;

        // 絵文字検出による強制ビットマップ化のときは UI も同期して可視化
        if (hasEmoji && bmpChk && !bmpChk.checked) bmpChk.checked = true;

        var svgText = useBitmap
            ? buildTextMarkSvgBitmap(text, fontFamily, bold)
            : buildTextMarkSvgVector(text, fontFamily, bold);

        if (!svgText) { showToast('テキストの描画に失敗しました'); return; }

        var prefix = hasEmoji ? 'emoji' : 'txt';
        var safeStem = text
            .replace(/[\\\/:*?"<>|]/g, '_')   // ファイル名NG文字
            .substring(0, 30);
        var base = prefix + ':' + safeStem + '.svg';
        var name = uniqueMarkName(base);

        state.uploadedMarks[name] = svgText;
        renderMarkList(markSearchEl.value || '');
        updateBatchDownloadButton();
        selectMark(name);
        showToast('追加: ' + name + (useBitmap ? ' (単色化)' : ' (ベクター)'));
        input.value = '';
    }

    (function () {
        var btn = $('addTextMarkBtn');
        if (btn) btn.addEventListener('click', addTextMark);
        var input = $('textMarkInput');
        if (input) {
            input.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' && !e.isComposing) {
                    e.preventDefault();
                    addTextMark();
                }
            });
        }
    }());

    // ============================================================
    // 13) Canvas レンダリング (NFC.html とほぼ同等)
    // ============================================================
    var renderScheduled = false;
    function render() {
        if (renderScheduled) return;
        renderScheduled = true;
        requestAnimationFrame(function () {
            renderScheduled = false;
            doRender();
        });
    }

    function doRender() {
        if (!canvas) return;
        var ctx = canvas.getContext('2d');
        var w = canvas.width, h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        drawBackground(ctx, w, h);
        drawProduct(ctx, w, h);

        if (!state.currentMarkImage) {
            if (hintEl) hintEl.hidden = false;
            return;
        }
        if (hintEl) hintEl.hidden = true;
        drawMark(ctx, w, h);
    }

    function drawBackground(ctx, w, h) {
        ctx.fillStyle = state.bgColor;
        ctx.fillRect(0, 0, w, h);

        if (!state.watermarkOn) return;
        var img = state.watermarkImage;
        if (!img || !img.naturalWidth) return;

        var tw = 220;
        var th = tw * (img.naturalHeight / img.naturalWidth || 1);
        var off = document.createElement('canvas');
        off.width  = Math.max(1, Math.ceil(tw));
        off.height = Math.max(1, Math.ceil(th));
        off.getContext('2d').drawImage(img, 0, 0, tw, th);
        var pat = ctx.createPattern(off, 'repeat');
        if (!pat) return;
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.translate(w / 2, h / 2);
        ctx.rotate(-20 * Math.PI / 180);
        var d = Math.ceil(Math.sqrt(w * w + h * h)) + Math.max(tw, th);
        ctx.fillStyle = pat;
        ctx.fillRect(-d / 2, -d / 2, d, d);
        ctx.restore();
    }

    function drawProduct(ctx, w, h) {
        var img = state.productImage;
        if (!img || !img.naturalWidth) return;

        var ps = 80;
        var base   = Math.min(w, h) * (ps / 100);
        var aspect = img.naturalWidth / img.naturalHeight || 1;
        var iw, ih;
        if (aspect >= 1) { iw = base; ih = base / aspect; }
        else             { ih = base; iw = base * aspect; }
        var cx = w * 0.5;
        var cy = h * 0.5;

        ctx.save();
        if (state.productShadowOn) {
            ctx.shadowColor   = hexAlphaToRgba(state.productShadowColor, state.productShadowAlpha);
            ctx.shadowBlur    = Math.max(0, base * (state.productShadowBlur    / 100));
            ctx.shadowOffsetX =            base * (state.productShadowOffsetX / 100);
            ctx.shadowOffsetY =            base * (state.productShadowOffsetY / 100);
        }
        ctx.drawImage(img, cx - iw / 2, cy - ih / 2, iw, ih);
        ctx.restore();
    }

    /* "#rrggbb" + alpha(0..1) -> "rgba(r,g,b,a)" */
    function hexAlphaToRgba(hex, alpha) {
        var a = (typeof alpha === 'number' && isFinite(alpha)) ? alpha : 0.3;
        var m = /^#?([a-f0-9]{6})$/i.exec(String(hex || '#000000'));
        if (!m) return 'rgba(0,0,0,' + a + ')';
        var n = parseInt(m[1], 16);
        var r = (n >> 16) & 0xff;
        var g = (n >> 8)  & 0xff;
        var b =  n        & 0xff;
        return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
    }

    function drawMark(ctx, w, h) {
        var img = state.currentMarkImage;
        if (!img || !img.naturalWidth) return;

        // ----------------------------------------------------------
        // NFC.html のフォント描画 (ctx.fillText) を Canvas 上で再現:
        //   - em-box (= data-mark-size %) サイズの正方形領域に
        //     アイコンを preserveAspectRatio="meet" で内接
        //   - scalePct: em-box サイズを scalePct/100 倍
        //   - offsetX/YPct: em-box 中心位置を元 em-box サイズの % 分平行移動
        // 「フォントで描画」がONの場合は実フォント (BaseMarks) を使い、
        // IcoMoonが付加する glyph padding まで含めてアプリと一致させる。
        // ----------------------------------------------------------
        var cx = w * (state.appMarkX / 100);
        var cy = h * (state.appMarkY / 100);
        var emSize = Math.min(w, h) * (state.appMarkSize / 100);

        var scale = state.scalePct / 100;
        var sizeAdj = emSize * scale;
        var offsetXPx = (state.offsetXPct / 100) * emSize;
        var offsetYPx = (state.offsetYPct / 100) * emSize;

        var iconCx = cx + offsetXPx;
        var iconCy = cy + offsetYPx;

        // 描画ルートはマークの出所で自動切替:
        //   ・font glyph + fontReady → ctx.fillText (アプリ実物と完全一致)
        //   ・SVG ドロップ / テキスト / 絵文字 → drawImage (rasterized SVG)
        //   ・font glyph だが fontReady=false (selection.json だけ読込時) → drawImage
        //     (loadMarkSvgText が selection.json の path を SVG 化したものを使う)
        var glyph = null;
        if (state.fontReady && state.currentMarkName &&
            getMarkSourceType(state.currentMarkName) === 'font') {
            var g = state.fontPack.glyphs[state.currentMarkName];
            glyph = g ? g.unicode : null;
        }
        var fontFamily = (state.fontPack && state.fontPack.family) || 'BaseMarks';

        ctx.save();
        ctx.globalAlpha = state.appMarkOpacity;
        ctx.shadowColor    = 'rgba(0,0,0,0.25)';
        ctx.shadowBlur     = Math.max(1, emSize * 0.02);
        ctx.shadowOffsetX  = Math.max(1, emSize * 0.01);
        ctx.shadowOffsetY  = Math.max(1, emSize * 0.01);

        if (glyph) {
            ctx.fillStyle = state.faceColor || '#333333';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = 'normal normal ' + sizeAdj + 'px "' + fontFamily + '"';
            ctx.fillText(glyph, iconCx, iconCy);
        } else {
            // SVG描画パス (フォント未ロード時 / OFF時 / 該当glyph無しの場合)
            //   IcoMoon は「glyph 高さ = em」「幅 = アスペクトに従う (em より広くてもOK)」
            //   なので、SVG モードもこれに合わせる (= em-height fit)。これで font ON/OFF
            //   とも同じ視覚サイズになり、出力 SVG (buildPlacedMarkSvg) とも一致する。
            var aspect = img.naturalWidth / img.naturalHeight || 1;
            var ih = sizeAdj;
            var iw = sizeAdj * aspect;
            ctx.drawImage(img, iconCx - iw / 2, iconCy - ih / 2, iw, ih);
        }
        ctx.restore();
    }

    // ============================================================
    // 14) 調整値の管理 (per-mark / バッチ)
    //     - SVG出力は廃止し、調整値を JSON で出力 / 読み込みする
    //     - 値は em-box ベース ("offsetXPct/Y%" = em-box サイズの %)
    // ============================================================
    function getDefaultAdjustment() {
        return {
            offsetXPct: 0,
            offsetYPct: 0,
            scalePct: 100
        };
    }

    // ---- 一括編集: マーク選択状態 ----
    function isMarkBatchSelected(name) {
        return Object.prototype.hasOwnProperty.call(state.selectedMarks, name);
    }
    function setBatchSelection(name, on) {
        if (on) state.selectedMarks[name] = true;
        else    delete state.selectedMarks[name];
        updateBatchUI();
    }
    function getBatchSelectedNames() {
        return Object.keys(state.selectedMarks).filter(function (name) {
            return !!getMarkSourceType(name);
        });
    }
    function updateBatchUI() {
        var n = getBatchSelectedNames().length;
        $('batchSelectedCount').textContent = n;
        $('resetSelectedTransform').disabled = (n === 0);

        // 「チェック中をまとめてDL」: チェック中マーク数で enable / カウント表示
        var batchSvgBtn = $('downloadPlacedMarkSvgBatch');
        if (batchSvgBtn) batchSvgBtn.disabled = (n === 0);
        var batchSvgCnt = $('placedMarkBatchCount');
        if (batchSvgCnt) batchSvgCnt.textContent = n;
    }

    function getCurrentAdjustmentSnapshot() {
        return {
            offsetXPct: state.offsetXPct,
            offsetYPct: state.offsetYPct,
            scalePct: state.scalePct
        };
    }

    // 現在のスライダー値を「現在のマークのみ」に保存 (バッチ伝搬しない)
    function saveCurrentAdjustmentLocal() {
        if (!state.currentMarkName) return;
        state.adjustments[state.currentMarkName] = getCurrentAdjustmentSnapshot();
    }

    // 現在のスライダー値を保存。
    //   ・batchEditMode = OFF (既定): 現在マークのみに保存 (チェック有無は無視)
    //   ・batchEditMode = ON: 現在マーク + チェック中マーク全てに同じ値を保存
    // ユーザが意図せず複数マークの値を変えてしまうのを防ぐため、伝搬は一括編集モード時のみ。
    function saveCurrentAdjustment() {
        saveCurrentAdjustmentLocal();
        if (!state.batchEditMode) return;
        var snapshot = getCurrentAdjustmentSnapshot();
        getBatchSelectedNames().forEach(function (name) {
            if (name === state.currentMarkName) return;
            state.adjustments[name] = {
                offsetXPct: snapshot.offsetXPct,
                offsetYPct: snapshot.offsetYPct,
                scalePct: snapshot.scalePct
            };
        });
    }

    // 指定マーク名の調整値を sliders / state に適用 (UIに反映)
    function applyAdjustmentToUI(adj) {
        setSlider('markOffsetX', 'markOffsetXNum', 'offsetXPct', adj.offsetXPct);
        setSlider('markOffsetY', 'markOffsetYNum', 'offsetYPct', adj.offsetYPct);
        setSlider('markScale',   'markScaleNum',   'scalePct',   adj.scalePct);
    }

    // ============================================================
    // 14b) 調整値JSONの入出力
    //   - 全マークの調整値を {iconKey: {offsetXPct, offsetYPct, scalePct}}
    //     形式で出力 (まとめて出力のみ)。NFC.html 側の MARK_ADJUSTMENTS に
    //     貼り込むか、ロード時に取り込んで反映する想定。
    //   - 読み込み: 以前のJSONを読み込んで作業を再開できる。
    // ============================================================

    // SVGファイル名 ("smile.svg", "music note.svg") → iconKey ("smile", "music-note")
    //   NFC.html の iconClass = "icon-" + iconKey と対応する。
    function filenameToIconKey(filename) {
        return String(filename || '')
            .replace(/\.svg$/i, '')
            .replace(/\s+/g, '-');
    }

    // 「変形ありかどうか」: 全てデフォルト値ならスキップ判定に使う
    function adjHasChange(adj) {
        if (!adj) return false;
        return (adj.offsetXPct || 0) !== 0
            || (adj.offsetYPct || 0) !== 0
            || (adj.scalePct == null ? 100 : adj.scalePct) !== 100;
    }

    // 現在の調整値からJSONオブジェクトを構築
    //   onlyChanged=true なら変形のあるマークのみ出力 (将来用)
    function buildAdjustmentsJsonObject(opts) {
        opts = opts || {};
        var onlyChanged = !!opts.onlyChanged;
        var adjustments = {};
        // フォントパック + 追加マークの統合一覧を、iconKey 順 (アルファベット) で安定出力
        var names = getAllMarkNames();
        names.sort();
        names.forEach(function (name) {
            var adj = state.adjustments[name] || getDefaultAdjustment();
            if (onlyChanged && !adjHasChange(adj)) return;
            var key = filenameToIconKey(name);
            adjustments[key] = {
                offsetXPct: +(+adj.offsetXPct || 0).toFixed(2),
                offsetYPct: +(+adj.offsetYPct || 0).toFixed(2),
                scalePct:   +(+(adj.scalePct == null ? 100 : adj.scalePct)).toFixed(2)
            };
        });
        var family = (state.fontPack && state.fontPack.family) || 'BaseMarks';
        var version = state.fontPack && state.fontPack.version
            ? 'v' + state.fontPack.version : '';
        return {
            version: 1,
            generatedAt: new Date().toISOString(),
            appliesToFont: family + (version ? ' ' + version : ''),
            description:
                'BaseMarks per-mark adjustment table. ' +
                'NFC.html の MARK_ADJUSTMENTS にこの "adjustments" オブジェクトを差し込むと、' +
                '各マークごとに em-box 中心の offset (% of em-box) と scale (% of em-box) が適用される。',
            adjustments: adjustments
        };
    }

    function buildAdjustmentsJsonText() {
        return JSON.stringify(buildAdjustmentsJsonObject(), null, 2);
    }

    // BASEアップロード用の .js ラッパ。
    //   <script src="..."> で読み込まれると window.BaseMarksAdjustments が定義される。
    //   NFC.html はこれを検知して MARK_ADJUSTMENTS にマージする。
    function buildAdjustmentsJsText() {
        var json = buildAdjustmentsJsonObject();
        var adjStr = JSON.stringify(json.adjustments, null, 2);
        var header =
            '/* BaseMarks per-mark adjustments\n' +
            ' * generated by tools/preview/ on ' + json.generatedAt + '\n' +
            ' * \n' +
            ' * NFC.html の <head> 内 (basemarks-embedded.css の <link> と同様の場所) に\n' +
            ' *   <script src="https://.../BaseMarks-adjustments.js"></script>\n' +
            ' * を置くと、各マークの位置・サイズ調整がランタイムに反映される。\n' +
            ' */\n';
        return header + 'window.BaseMarksAdjustments = ' + adjStr + ';\n';
    }

    function getTimestampString() {
        var now = new Date();
        var pad = function (n) { return (n < 10 ? '0' : '') + n; };
        return now.getFullYear() +
            pad(now.getMonth() + 1) +
            pad(now.getDate()) + '-' +
            pad(now.getHours()) +
            pad(now.getMinutes()) +
            pad(now.getSeconds());
    }

    function triggerFileDownload(text, mime, fname) {
        var blob = new Blob([text], { type: mime + ';charset=utf-8' });
        var url  = URL.createObjectURL(blob);
        var a    = document.createElement('a');
        a.href = url;
        a.download = fname;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }

    /* 指定マークを「本体 (背) の縦横比をそのまま」反映した SVG として書き出す。
       opts (省略可) で別マークを指定可:
         { name: string, svgText: string, adj: {offsetXPct, offsetYPct, scalePct} }
       省略時は現在選択中のマーク + 現在のスライダー値を使う。

       出力 viewBox は PRODUCT_BACK_BBOX (商品 SVG の中の「背 = 取っ手抜きの本体」部分)
       に対応する 876×875 になる。プレビュー上で目視している「背に対する相対位置・サイズ」が
       そのまま出力 SVG に反映されるため、xTool 等で「本体サイズの枠」と完全に一致する。

       マーク自身は canvas drawMark / NFC.html ctx.fillText と同じく
       「正方形 em-box (appMarkSize% × canvasMin) に preserveAspectRatio=meet で内接」
       で配置する。マークの絵自体の縦横比はそのまま (forced 1:1 にはならず)、
       bounding box (em-box) は全マーク統一サイズなのでレイアウトしやすい挙動。

       本体イラスト・背景・透かしは含まれない (マークのみ)。
       マーク色は state.faceColor (= 色2 / マーク色) を fill="black" 系統に当てた状態で出力。 */
    function buildPlacedMarkSvg(opts) {
        opts = opts || {};
        var name   = opts.name || state.currentMarkName;
        if (!name) return null;

        // 「フォントパック由来 (= selection.json に path 持ち)」を最優先で解決。
        //   見つかればパスデータを直接埋め込めるので、DOMParser を介さない高速 path。
        //   見つからなければ追加マーク (uploadedMarks / 旧来) の SVG として処理。
        var glyph  = opts.glyph || getFontGlyph(name);
        var rawSvg = opts.svgText;
        if (!rawSvg && !glyph) {
            rawSvg = state.uploadedMarks[name] || state.currentMarkSvgText;
        }
        if (!glyph && !rawSvg) return null;

        var adj = opts.adj || {
            offsetXPct: state.offsetXPct,
            offsetYPct: state.offsetYPct,
            scalePct:   state.scalePct
        };
        var offsetXPct = (typeof adj.offsetXPct === 'number') ? adj.offsetXPct : 0;
        var offsetYPct = (typeof adj.offsetYPct === 'number') ? adj.offsetYPct : 0;
        var scalePct   = (typeof adj.scalePct   === 'number') ? adj.scalePct   : 100;

        // ---------------- 本体 (productImage) の実アスペクトを反映 ----------------
        // preview.js の drawProduct と同じく、canvas の min × 80% を「最長辺」として
        // 本体画像のアスペクトを保つように iw_body × ih_body で配置している。
        var W = canvas.width  || 600;
        var H = canvas.height || 600;
        var canvasMin = Math.min(W, H);

        var prodImg = state.productImage;
        var prodNatW = (prodImg && prodImg.naturalWidth)  || 1024;
        var prodNatH = (prodImg && prodImg.naturalHeight) || 1024;
        var bodyAspect = prodNatW / prodNatH;
        var baseBody = canvasMin * 0.8;
        var iwBody, ihBody;
        if (bodyAspect >= 1) { iwBody = baseBody; ihBody = baseBody / bodyAspect; }
        else                 { ihBody = baseBody; iwBody = baseBody * bodyAspect; }
        var bodyLeftPx = (W - iwBody) / 2;
        var bodyTopPx  = (H - ihBody) / 2;

        // ---------------- マークのキャンバス上の em-box (正方形) ----------------
        // canvas drawMark と同じく、em-box は正方形 (= appMarkSize% × canvasMin)。
        // マーク自身の縦横比は内側 SVG の preserveAspectRatio="xMidYMid meet" で
        // 自動的に保持されるため、ここでは em-box を正方形のまま埋め込む。
        // (NFC.html / canvas のフォント描画と完全に同じ「em-box 中心揃え」の挙動)
        var emPxCanvas = canvasMin * (state.appMarkSize / 100);
        var markCxPx   = W * (state.appMarkX / 100) + (offsetXPct / 100) * emPxCanvas;
        var markCyPx   = H * (state.appMarkY / 100) + (offsetYPct / 100) * emPxCanvas;
        var emScaledPx = emPxCanvas * (scalePct / 100);

        // 内側 SVG の viewBox 補完用にだけ parse (positioning 計算には未使用)
        var markVb = parseSvgViewBox(rawSvg);

        // ---------------- 出力 viewBox: 「背 (取っ手抜きの本体)」の bbox を採用 ----------------
        //   ユーザは preview 上で 背 (= 丸い四角の本体) を視覚的な「本体」として認識し、
        //   マークを背の右下などに配置している。そのため出力 viewBox を商品 SVG 全体
        //   (1024×1024、取っ手付き) ではなく「背の bbox (876×875)」にすることで、
        //   preview と完全に同じ「背に対する相対位置・サイズ」が出力される。
        //
        //   canvas px → product image 座標 → 背 bbox 座標 (= 出力 viewBox 座標)
        //   への変換を行う。
        var canvasToProductSx = prodNatW / iwBody;     // canvas px 1 = product 何単位 (X)
        var canvasToProductSy = prodNatH / ihBody;     //                                  (Y)
        // (1:1 商品では Sx == Sy だが、将来 非正方の商品に備えて分けて計算しておく)

        var OUT_W = PRODUCT_BACK_BBOX.w;
        var OUT_H = PRODUCT_BACK_BBOX.h;

        // マーク中心: canvas → product → 背 bbox 座標
        var markCxProd = (markCxPx - bodyLeftPx) * canvasToProductSx;
        var markCyProd = (markCyPx - bodyTopPx)  * canvasToProductSy;
        var markCxVb = markCxProd - PRODUCT_BACK_BBOX.x;
        var markCyVb = markCyProd - PRODUCT_BACK_BBOX.y;

        // em-box サイズ: canvas → product (= 出力 viewBox と同じ単位)
        //   product が 1:1 でない場合は Sx と Sy の幾何平均を使う (em-box は正方形なので
        //   片方の軸だけに合わせるとマーク全体が長方形に歪む)。
        var canvasToProductS = Math.sqrt(canvasToProductSx * canvasToProductSy);
        var emSizeVb = emScaledPx * canvasToProductS;

        // ---------------- マーク本体: 着色 + DOM パース ----------------
        //   ネスト <svg> + preserveAspectRatio="xMidYMid meet" 方式だと xTool 等
        //   一部レンダラが preserveAspectRatio を無視して 1:1 にストレッチしてしまう。
        //   これを回避するため、マーク内容を <g transform="translate scale"> で
        //   座標変換して埋め込む (= preserveAspectRatio に依存しない平坦な配置)。
        //
        //   色は exportMarkColorMode で切替:
        //     'black' → #000 で固定 (Explorer/ビューアの白背景でも視認可能)
        //     'face'  → state.faceColor (プレビューと同色)
        //   面色が白等で「枠だけ見えて中身が見えない」状態になり、ユーザが
        //   「パラメータ反映されてない?」と誤認するのを防ぐため 既定は 'black'。
        var exportColor = (state.exportMarkColorMode === 'face')
            ? (state.faceColor || '#000000')
            : '#000000';

        var vbX = 0, vbY = 0, vbW = 0, vbH = 0;
        var inner = '';
        var rootAttrs = '';

        if (glyph) {
            // -------- フォントパック由来: selection.json の path をそのまま埋め込み --------
            //   座標は y-down (= 通常の SVG)。 viewBox は (0, 0, glyph.width, unitsPerEm)。
            //   横幅 = horiz-adv-x なので、ribbon_ver2 のような 横長 glyph も
            //   フォント描画と寸分一致でレイアウトされる。
            var unitsPerEm = state.fontPack.unitsPerEm || 1024;
            vbW = glyph.width || unitsPerEm;
            vbH = unitsPerEm;
            for (var pi = 0; pi < glyph.paths.length; pi++) {
                var pd = glyph.paths[pi];
                var pattrs = glyph.attrs[pi] || {};
                var pas = '';
                for (var pk in pattrs) {
                    if (!Object.prototype.hasOwnProperty.call(pattrs, pk)) continue;
                    pas += ' ' + pk + '="' + escapeXml(String(pattrs[pk])) + '"';
                }
                inner += '<path d="' + escapeXml(pd) + '"' + pas + '/>';
            }
            // group に色を当てる (個別 path に fill が無い場合のフォールバック)
            rootAttrs = ' fill="' + escapeXml(exportColor) + '"';
        } else {
            // -------- 追加マーク (uploadedMarks / テキスト / 絵文字): SVG パース --------
            var tintedSvg = applyMarkColor(rawSvg, exportColor);

            var doc, rootSvg;
            try {
                doc = new DOMParser().parseFromString(tintedSvg, 'image/svg+xml');
                rootSvg = doc && doc.documentElement;
            } catch (e) {
                rootSvg = null;
            }
            if (!rootSvg || rootSvg.nodeName.toLowerCase() !== 'svg' ||
                rootSvg.getElementsByTagName('parsererror').length) {
                return null;
            }

            // viewBox 解決: SVG 自身の viewBox > キャッシュ > rawSvg からパース > width/height
            var vbStr = rootSvg.getAttribute('viewBox');
            if (vbStr) {
                var parts = vbStr.trim().split(/[\s,]+/).map(parseFloat);
                if (parts.length === 4 && parts.every(function (n) { return isFinite(n); })) {
                    vbX = parts[0]; vbY = parts[1]; vbW = parts[2]; vbH = parts[3];
                }
            }
            if (!vbW || !vbH) {
                var vbFallback = (name === state.currentMarkName ? state.currentMarkViewBox : null) || markVb;
                if (vbFallback) {
                    vbX = vbFallback.x; vbY = vbFallback.y;
                    vbW = vbFallback.w; vbH = vbFallback.h;
                }
            }
            if (!vbW || !vbH) {
                vbW = parseFloat(rootSvg.getAttribute('width'))  || 1024;
                vbH = parseFloat(rootSvg.getAttribute('height')) || 1024;
            }

            // root <svg> 上のスタイル継承属性 (fill="none" 等) を <g> に転写
            var SKIP_ROOT_ATTRS = {
                'xmlns': 1, 'xmlns:xlink': 1, 'xmlns:svg': 1,
                'version': 1, 'width': 1, 'height': 1,
                'viewBox': 1, 'x': 1, 'y': 1,
                'preserveAspectRatio': 1, 'id': 1, 'class': 1
            };
            for (var ai = 0; ai < rootSvg.attributes.length; ai++) {
                var attr = rootSvg.attributes[ai];
                if (Object.prototype.hasOwnProperty.call(SKIP_ROOT_ATTRS, attr.name)) continue;
                rootAttrs += ' ' + attr.name + '="' + escapeXml(attr.value) + '"';
            }
            // マーク内 child を全てシリアライズ (defs / path / image / filter 等)
            var serializer = new XMLSerializer();
            for (var ci = 0; ci < rootSvg.childNodes.length; ci++) {
                try { inner += serializer.serializeToString(rootSvg.childNodes[ci]); }
                catch (eSer) { /* skip */ }
            }
        }

        // ---- マーク自体の transform: 「em 高さ基準」スケール ----
        //   NFC.html ランタイム (= BaseMarks フォント描画) は IcoMoon の仕様で
        //   「glyph 高さ = em (1024)」「glyph 幅 = (source W / source H) × 1024」
        //   = horiz-adv-x として配置される。例: ribbon_ver2.svg (618×385) は
        //   フォントでは 1644×1024 にスケールされ、ctx.fillText で描かれると
        //   実描画サイズは「幅 1.605×em / 高さ 1×em」となる。
        //
        //   そのため、出力 SVG でも「マーク高さ = em-box サイズ」「幅 = アスペクト
        //   から自動 (em より大きくなることもあり得る)」にフィットさせる。
        //   こうしないと、横長 SVG ほど大幅に小さく出力されてしまう
        //   (旧コードは meet = 長辺フィット = 横長 SVG の場合は幅基準で縮めてしまい
        //    フォント描画と一致しなかった)。
        //
        //   結果として:
        //     - 1:1 SVG (例: ghost 716×769, 概ね正方形)        → 旧と同じ
        //     - 横長 SVG (例: ribbon_ver2 618×385)             → 1.605× 横幅で出力
        //     - 縦長 SVG (例: rabbit 560×764, 縦の方が長い)     → 高さ em, 幅は em×0.733
        //
        //   配置の中心 (markCxVb, markCyVb) と高さ (emSizeVb) は preview と一致。
        var markScale = emSizeVb / vbH;
        var contentW = vbW * markScale;     // = emSizeVb × (vbW / vbH)
        var contentH = vbH * markScale;     // = emSizeVb (em 高さに一致)
        var contentLeft = markCxVb - contentW / 2;
        var contentTop  = markCyVb - contentH / 2;
        var tx = contentLeft - vbX * markScale;
        var ty = contentTop  - vbY * markScale;

        var sourceTag = glyph ? 'font' : 'svg';
        var serialized =
            '<g id="placedMark" data-basemarks-mark="' + escapeXml(name) + '"' +
            ' data-basemarks-source="' + sourceTag + '"' +
            rootAttrs +
            ' transform="translate(' + formatNum(tx) + ' ' + formatNum(ty) + ') ' +
                        'scale(' + formatNum(markScale) + ')">' +
            inner +
            '</g>';

        var frameSvg = buildBodyFrameSvg(state.exportFrameMode || 'dashed', OUT_W, OUT_H);

        // ---------------- 物理サイズ ----------------
        //   width(mm) は state.exportWidthMm、height(mm) は state.exportHeightMm (>0なら手動値、それ以外は本体比から自動)
        //   exportWidthMm <= 0 (空欄/0) なら単位なし出力にフォールバック
        var widthMm  = parseFloat(state.exportWidthMm);
        var heightMm = parseFloat(state.exportHeightMm);
        var hasPhysical = isFinite(widthMm) && widthMm > 0;
        var widthAttr, heightAttr;
        if (hasPhysical) {
            var hMm = (isFinite(heightMm) && heightMm > 0) ? heightMm : widthMm * (OUT_H / OUT_W);
            widthAttr  = formatNum(widthMm) + 'mm';
            heightAttr = formatNum(hMm)     + 'mm';
        } else {
            widthAttr  = formatNum(OUT_W);
            heightAttr = formatNum(OUT_H);
        }

        var sourceLabel = glyph
            ? ('font glyph (' + (state.fontPack.family || 'BaseMarks') +
               (state.fontPack.version ? ' v' + state.fontPack.version : '') +
               ', w=' + (glyph.width || vbW) + '/' + (state.fontPack.unitsPerEm || 1024) + ')')
            : 'svg / text';
        var header = '<?xml version="1.0" encoding="UTF-8"?>\n' +
            '<!-- BaseMarks placed-mark SVG (mark="' + name + '"), generated ' + getTimestampString() + ' -->\n' +
            '<!-- source: ' + sourceLabel + ' -->\n' +
            '<!-- frame mode: ' + (state.exportFrameMode || 'dashed') +
                ' / color: ' + exportColor + ' (' + (state.exportMarkColorMode || 'black') + ') -->\n' +
            '<!-- output viewBox = product back bbox (handle excluded): ' +
                formatNum(OUT_W) + ' x ' + formatNum(OUT_H) + ' -->\n' +
            '<!-- mark center (viewBox units): ' + formatNum(markCxVb) + ', ' + formatNum(markCyVb) +
                ' / em-box size: ' + formatNum(emSizeVb) + ' -->\n' +
            '<!-- adjustments: offsetX=' + formatNum(offsetXPct) + '% offsetY=' + formatNum(offsetYPct) +
                '% scale=' + formatNum(scalePct) + '% -->\n' +
            (hasPhysical ? '<!-- physical size: ' + widthAttr + ' x ' + heightAttr + ' -->\n' : '');
        var outerOpen = '<svg xmlns="http://www.w3.org/2000/svg" ' +
            'width="' + widthAttr + '" height="' + heightAttr + '" ' +
            'viewBox="0 0 ' + formatNum(OUT_W) + ' ' + formatNum(OUT_H) + '">\n';
        return header + outerOpen + frameSvg + '  ' + serialized + '\n</svg>\n';
    }

    /* xTool 等の自動トリミング対策。
       SVG の width/height/viewBox を無視して中身の bbox にフィットさせるアプリでも、
       本体サイズが保たれるよう外枠を同梱する。インポート後に枠だけ消せばOK。
       本体が正方形でない場合に対応するため OUT_W / OUT_H の両方を受け取る。 */
    function buildBodyFrameSvg(mode, OUT_W, OUT_H) {
        if (typeof OUT_H !== 'number') OUT_H = OUT_W;   // 後方互換 (旧シグネチャ)
        var GROUP_OPEN  = '  <g id="bodyFrame" data-basemarks-frame="1">\n';
        var GROUP_CLOSE = '  </g>\n';
        var common = 'fill="none" vector-effect="non-scaling-stroke" ';
        var wStr = formatNum(OUT_W);
        var hStr = formatNum(OUT_H);

        if (mode === 'none') return '';

        if (mode === 'transparent') {
            // 完全に透明な矩形。stroke も fill も無いのでアプリによっては bbox から除外される。
            return GROUP_OPEN +
                '    <rect x="0" y="0" width="' + wStr + '" height="' + hStr + '" ' +
                'fill="none" stroke="none" pointer-events="none" />\n' +
                GROUP_CLOSE;
        }

        if (mode === 'cornerMarks') {
            // トンボ一辺は短辺の 4% 程度
            var len = formatNum(Math.min(OUT_W, OUT_H) * 0.04);
            var sw  = 'stroke="#999999" stroke-width="2" ' + common;
            var rX = wStr, rY = hStr;
            var rXm = formatNum(OUT_W - parseFloat(len));
            var rYm = formatNum(OUT_H - parseFloat(len));
            var lines = [
                // 左上
                '<polyline points="0,' + len + ' 0,0 ' + len + ',0" ' + sw + '/>',
                // 右上
                '<polyline points="' + rXm + ',0 ' + rX + ',0 ' + rX + ',' + len + '" ' + sw + '/>',
                // 右下
                '<polyline points="' + rX + ',' + rYm + ' ' + rX + ',' + rY + ' ' + rXm + ',' + rY + '" ' + sw + '/>',
                // 左下
                '<polyline points="' + len + ',' + rY + ' 0,' + rY + ' 0,' + rYm + '" ' + sw + '/>'
            ];
            return GROUP_OPEN + '    ' + lines.join('\n    ') + '\n' + GROUP_CLOSE;
        }

        // dashed (default) or solid
        var dash = (mode === 'solid') ? '' : 'stroke-dasharray="8 6" ';
        return GROUP_OPEN +
            '    <rect x="0" y="0" width="' + wStr + '" height="' + hStr + '" ' +
            'stroke="#999999" stroke-width="1" ' + dash + common + '/>\n' +
            GROUP_CLOSE;
    }

    function formatNum(n) {
        if (!isFinite(n)) return '0';
        return String(Math.round(n * 1000) / 1000);
    }

    function updatePlacedMarkSvgButton() {
        var btn = $('downloadPlacedMarkSvg');
        if (!btn) return;
        var hasSelected = !!state.currentMarkName &&
            (!!state.currentMarkSvgText || !!getFontGlyph(state.currentMarkName));
        btn.disabled = !hasSelected;
    }

    function updateJsonOutput() {
        var hasAny = getAllMarkNames().length > 0;
        var pre = $('jsonOutput');
        if (!pre) return;
        if (!hasAny) {
            pre.textContent = '―';
            return;
        }
        pre.textContent = buildAdjustmentsJsonText();
    }

    function updateOutputButtons() {
        var has = getAllMarkNames().length > 0;
        ['downloadAdjustmentsJs', 'downloadAdjustmentsJson', 'copyAdjustmentsJson']
            .forEach(function (id) {
                var el = $(id);
                if (el) el.disabled = !has;
            });
        updatePlacedMarkSvgButton();
    }

    function updateOutputPreview() {
        updateJsonOutput();
    }

    (function () {
        var sel = $('exportFrameMode');
        if (!sel) return;
        sel.value = state.exportFrameMode;
        sel.addEventListener('change', function () {
            state.exportFrameMode = this.value || 'dashed';
        });
    }());

    (function () {
        var sel = $('exportMarkColorMode');
        if (!sel) return;
        sel.value = state.exportMarkColorMode || 'black';
        sel.addEventListener('change', function () {
            state.exportMarkColorMode = this.value || 'black';
        });
    }());

    (function () {
        var inp = $('exportWidthMm');
        if (!inp) return;
        inp.value = state.exportWidthMm;
        var onChange = function () {
            var v = parseFloat(this.value);
            // 空欄や非数値 → 0 (単位なし出力にフォールバック)
            state.exportWidthMm = (isFinite(v) && v >= 0) ? v : 0;
        };
        inp.addEventListener('input',  onChange);
        inp.addEventListener('change', onChange);
    }());

    (function () {
        var inp = $('exportHeightMm');
        if (!inp) return;
        inp.value = (state.exportHeightMm > 0) ? state.exportHeightMm : '';
        var onChange = function () {
            var v = parseFloat(this.value);
            // 空欄や非数値 / 0 → 自動算出 (本体画像のアスペクト比から)
            state.exportHeightMm = (isFinite(v) && v > 0) ? v : 0;
        };
        inp.addEventListener('input',  onChange);
        inp.addEventListener('change', onChange);
    }());

    /* OS横断で安全になるようファイル名NG文字 (Win禁則 + 制御文字) と区切りを置換。
       Japanese 等の Unicode 文字は基本そのまま残す。 */
    function sanitizePlacedMarkFilename(name) {
        return String(name || 'mark')
            .replace(/\.svg$/i, '')
            .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
            .replace(/\s+/g, '_')
            .substring(0, 100);
    }

    $('downloadPlacedMarkSvg').addEventListener('click', function () {
        saveCurrentAdjustment();
        var svgText = buildPlacedMarkSvg();
        if (!svgText) {
            showToast('マークが選択されていません / SVG解析に失敗しました');
            return;
        }
        var fname = 'BaseMark-placed-' + sanitizePlacedMarkFilename(state.currentMarkName) +
            '-' + getTimestampString() + '.svg';
        triggerFileDownload(svgText, 'image/svg+xml', fname);
        showToast('ダウンロード: ' + fname);
    });

    /* チェックの入ったマークだけを、それぞれの per-mark 調整値で SVG ダウンロード。
       一括編集モードが OFF の間は、スライダー操作でパラメーターが他マークに同期されない
       ため、安心して複数チェックして DL できる。
       ブラウザは短時間に複数 download を発火するとブロックする (最初の数件後にユーザー承認が必要)
       ため、setTimeout で 250ms 間隔の逐次発火にしている。 */
    $('downloadPlacedMarkSvgBatch').addEventListener('click', function () {
        saveCurrentAdjustment();  // 現在編集中の調整値を確定
        var names = getBatchSelectedNames();
        if (!names.length) {
            showToast('チェック中のマークがありません');
            return;
        }
        var ts = getTimestampString();
        var delayMs = 250;
        var okCount = 0, ngCount = 0;

        showToast('全件書き出し開始: ' + names.length + '件 (約' +
            Math.ceil(names.length * delayMs / 1000) + '秒)');

        names.forEach(function (name, idx) {
            setTimeout(function () {
                var adj = state.adjustments[name] || getDefaultAdjustment();
                // buildPlacedMarkSvg は font glyph / uploaded SVG どちらでも自動判定する
                var output = buildPlacedMarkSvg({ name: name, adj: adj });
                if (!output) { ngCount++; return; }
                var fname = 'BaseMark-placed-' + sanitizePlacedMarkFilename(name) +
                    '-' + ts + '.svg';
                triggerFileDownload(output, 'image/svg+xml', fname);
                okCount++;

                if (idx === names.length - 1) {
                    // 最後の発火 → ダウンロード処理を少し待ってから完了トースト
                    setTimeout(function () {
                        var msg = '全件書き出し完了: ' + okCount + '件';
                        if (ngCount > 0) msg += ' / 失敗 ' + ngCount + '件';
                        showToast(msg);
                    }, 200);
                }
            }, idx * delayMs);
        });
    });

    $('downloadAdjustmentsJs').addEventListener('click', function () {
        saveCurrentAdjustment();
        var text = buildAdjustmentsJsText();
        var fname = 'BaseMarks-adjustments-' + getTimestampString() + '.js';
        triggerFileDownload(text, 'application/javascript', fname);
        var n = Object.keys(buildAdjustmentsJsonObject().adjustments).length;
        showToast('ダウンロード: ' + fname + ' (' + n + 'マーク)');
    });

    $('downloadAdjustmentsJson').addEventListener('click', function () {
        saveCurrentAdjustment();
        var json = buildAdjustmentsJsonObject();
        var text = JSON.stringify(json, null, 2);
        var fname = 'BaseMarks-adjustments-' + getTimestampString() + '.json';
        triggerFileDownload(text, 'application/json', fname);
        var n = Object.keys(json.adjustments).length;
        showToast('ダウンロード: ' + fname + ' (' + n + 'マーク)');
    });

    $('copyAdjustmentsJson').addEventListener('click', function () {
        saveCurrentAdjustment();
        var text = buildAdjustmentsJsonText();
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(
                function () { showToast('JSONをクリップボードにコピーしました'); },
                function () { fallbackCopy(text); }
            );
        } else {
            fallbackCopy(text);
        }
    });

    // JSON読み込み: ボタン → 隠しfile input
    $('loadAdjustmentsJsonBtn').addEventListener('click', function () {
        $('loadAdjustmentsJsonInput').click();
    });
    $('loadAdjustmentsJsonInput').addEventListener('change', function () {
        var f = this.files && this.files[0];
        this.value = '';
        if (!f) return;
        var fr = new FileReader();
        fr.onload = function () {
            var text = String(fr.result || '');
            var obj = parseAdjustmentsText(text, f.name);
            if (!obj) {
                showToast('ファイルの解析に失敗しました');
                return;
            }
            importAdjustmentsJson(obj);
        };
        fr.onerror = function () { showToast('ファイル読み込みに失敗しました'); };
        fr.readAsText(f);
    });

    // .json / .js (window.BaseMarksAdjustments = {...};) のどちらでも受け付ける
    function parseAdjustmentsText(text, hintName) {
        if (!text) return null;
        var trimmed = text.trim();

        // まず JSON として直接パースを試みる
        if (trimmed.charAt(0) === '{') {
            try { return JSON.parse(trimmed); } catch (e) { /* fallthrough */ }
        }

        // .js ラッパから {...} を抽出
        //   window.BaseMarksAdjustments = { ... };
        //   または var BaseMarksAdjustments = { ... };
        var m = text.match(/(?:window\.)?BaseMarksAdjustments\s*=\s*(\{[\s\S]*?\})\s*;?\s*$/);
        if (!m) {
            // 緩めの抽出: 最後の "= { ... };" を探す
            m = text.match(/=\s*(\{[\s\S]*\})\s*;?\s*$/);
        }
        if (m) {
            try {
                return { adjustments: JSON.parse(m[1]) };
            } catch (e) {
                console.error('[preview] inline JS object parse error', e, hintName);
            }
        }
        return null;
    }

    // JSON → state.adjustments への取り込み
    //   - キーは iconKey (例: "music-note")。SVG ファイル名は "music note.svg" のように
    //     スペース含みのこともあるため、候補を順に試す。
    //   - 未読み込みのキーに対する調整値は state.adjustments に保留しておき、
    //     後から該当 SVG がアップロードされた時点で利用可能にする。
    function importAdjustmentsJson(obj) {
        if (!obj || typeof obj !== 'object') {
            showToast('JSON形式が不正です');
            return;
        }
        var adjustments = obj.adjustments || obj;
        if (!adjustments || typeof adjustments !== 'object') {
            showToast('"adjustments" プロパティが見つかりません');
            return;
        }
        var matched = 0, pending = 0;
        var keys = Object.keys(adjustments);
        keys.forEach(function (key) {
            var v = adjustments[key];
            if (!v || typeof v !== 'object') return;
            var adj = {
                offsetXPct: clamp(+v.offsetXPct || 0, -50, 50),
                offsetYPct: clamp(+v.offsetYPct || 0, -50, 50),
                scalePct:   clamp(+(v.scalePct == null ? 100 : v.scalePct), 10, 200)
            };
            var fname = findUploadedFilenameForIconKey(key);
            if (fname) {
                state.adjustments[fname] = adj;
                matched++;
            } else {
                // SVG 未アップロードの場合は iconKey をそのままキーとして保留
                state.adjustments[key + '.svg'] = adj;
                pending++;
            }
        });

        // 現在のマークに変更があればUIへ反映
        if (state.currentMarkName && state.adjustments[state.currentMarkName]) {
            applyAdjustmentToUI(state.adjustments[state.currentMarkName]);
        }
        render();
        updateJsonOutput();
        renderMarkList(markSearchEl.value || '');
        showToast(
            matched + '件を反映' +
            (pending ? ' / ' + pending + '件は対応SVGが未読み込み (アップロード後に反映)' : '')
        );
    }

    function findUploadedFilenameForIconKey(key) {
        if (!key) return null;
        // フォントパックの glyph が最優先 (iconKey はそのままglyph名)
        if (state.fontPack && state.fontPack.glyphs[key]) return key;
        // 旧形式: "music-note" -> "music note" のスペース展開も試す
        var spaced = key.replace(/-/g, ' ');
        if (state.fontPack && state.fontPack.glyphs[spaced]) return spaced;

        var candidates = [
            key + '.svg',
            spaced + '.svg'
        ];
        for (var i = 0; i < candidates.length; i++) {
            if (Object.prototype.hasOwnProperty.call(state.uploadedMarks, candidates[i])) {
                return candidates[i];
            }
        }
        // 大小文字・スペース揺れを許容してざっくり探索
        var keyNorm = key.toLowerCase().replace(/[-\s]/g, '');
        var names = Object.keys(state.uploadedMarks);
        for (var j = 0; j < names.length; j++) {
            var n = names[j];
            var nNorm = n.replace(/\.svg$/i, '').toLowerCase().replace(/[-\s]/g, '');
            if (nNorm === keyNorm) return n;
        }
        // フォント glyph の正規化マッチング
        if (state.fontPack && state.fontPack.glyphs) {
            var fontNames = Object.keys(state.fontPack.glyphs);
            for (var f = 0; f < fontNames.length; f++) {
                var fn = fontNames[f];
                var fnNorm = fn.toLowerCase().replace(/[-\s]/g, '');
                if (fnNorm === keyNorm) return fn;
            }
        }
        return null;
    }

    function fallbackCopy(text) {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); showToast('コピーしました'); }
        catch (e) { showToast('コピーに失敗しました'); }
        document.body.removeChild(ta);
    }

    // ============================================================
    // 15) Canvas クリックでオフセットを直感操作
    //     - 通常クリック: マーク中心 → クリック位置 を SVG 内 offset として設定
    //     - Shift+クリック: アプリ既定値 (data-mark-x/y) を移動 (プレビュー専用)
    // ============================================================
    canvas.addEventListener('click', function (e) {
        if (!state.currentMarkImage) return;
        var rect = canvas.getBoundingClientRect();
        var px = (e.clientX - rect.left) * (canvas.width  / rect.width);
        var py = (e.clientY - rect.top)  * (canvas.height / rect.height);

        if (e.shiftKey) {
            setSlider('appMarkX', 'appMarkXNum', 'appMarkX', Math.round((px / canvas.width)  * 100));
            setSlider('appMarkY', 'appMarkYNum', 'appMarkY', Math.round((py / canvas.height) * 100));
        } else {
            var cxPx = canvas.width  * (state.appMarkX / 100);
            var cyPx = canvas.height * (state.appMarkY / 100);
            var emSize = Math.min(canvas.width, canvas.height) * (state.appMarkSize / 100);
            // 出力モデルと一致: offsetXPx = (offsetXPct / 100) * emSize
            //   → offsetXPct = (px - cxPx) / emSize * 100
            var newOffX = clamp((px - cxPx) / emSize * 100, -50, 50);
            var newOffY = clamp((py - cyPx) / emSize * 100, -50, 50);
            setSlider('markOffsetX', 'markOffsetXNum', 'offsetXPct', round05(newOffX));
            setSlider('markOffsetY', 'markOffsetYNum', 'offsetYPct', round05(newOffY));
            saveCurrentAdjustment();
            updateJsonOutput();
        }
        render();
    });

    function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
    function round05(v) { return Math.round(v * 2) / 2; }

    // ============================================================
    // 16) Toast
    // ============================================================
    function showToast(msg) {
        var t = document.createElement('div');
        t.className = 'toast';
        t.textContent = msg;
        document.body.appendChild(t);
        setTimeout(function () { t.remove(); }, 2500);
    }

    // ============================================================
    // 17) 初期化
    // ============================================================
    function init() {
        setFontPackStatus('empty', 'IcoMoonのzipをドロップしてください (woff/json単体可)');
        renderMarkList('');
        ensureProductImage();
        ensureWatermarkImage();
        // HTTP配信のとき限定: ./fonts/BaseMarks/ から自動ロード試行
        // file:// または該当ファイル不在のときは catch でフォールバック (UIから手動ロード可)
        tryAutoLoadDefaultFontPack();
        render();
        updateBatchDownloadButton();
        updateBatchUI();
    }

    /* HTTP/HTTPS 配信されている場合のみ、./fonts/BaseMarks/ にあるフォントパックを
       自動ロード。配置ファイル: ./fonts/BaseMarks/selection.json と
       ./fonts/BaseMarks/fonts/BaseMarks.woff (任意・無くてもOK)。
       file:// や該当ファイル不在のときは黙ってスキップし、ユーザに UI から
       ドロップしてもらう (setFontPackStatus は 'empty' のまま)。 */
    function tryAutoLoadDefaultFontPack() {
        if (location.protocol === 'file:') return;
        var basePath = './fonts/BaseMarks/';
        setFontPackStatus('loading', '同梱フォントを読込中…');
        Promise.all([
            fetch(basePath + 'selection.json').then(function (r) {
                if (!r.ok) throw new Error('selection.json fetch failed: ' + r.status);
                return r.text();
            }),
            fetch(basePath + 'fonts/BaseMarks.woff').then(function (r) {
                if (!r.ok) throw new Error('woff fetch failed: ' + r.status);
                return r.arrayBuffer();
            })
        ]).then(function (rs) {
            processFontPackJson(rs[0], rs[1], 'woff', 'BaseMarks (同梱)');
        }).catch(function (err) {
            console.info('[preview] auto-load skipped (drop a zip to import):', err.message);
            setFontPackStatus('empty', 'IcoMoonのzipをドロップしてください (woff/json単体可)');
        });
    }

    init();
})();
