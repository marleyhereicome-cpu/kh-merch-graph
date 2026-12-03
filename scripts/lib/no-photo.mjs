// 写真のない商品の代わりの表示（2026-11-30〜、claude/PR138の判断を受けた直し_依頼_2026-11-30.md の 1）。
// 写真が無いことを「行き止まり」に見せず、くすっと笑えて、「品は実在し、下の情報は出典つき」と分かる表示にする。
//   - 4種類の言い回しとアイコン（web/no-photo/<kind>.svg、自前の線画）。品ごとに sku_id から決まった1つを出す
//     （再読み込みや言語の切り替えで変わらない）。
//   - 小さい場所（カード・季節の棚）はアイコン＋見出しの1行。商品ページ・詳細パネルは、説明1行と出典へのリンクも出す。
//   - 自前の図なので「Image: <サイト名>」のクレジットは出さない。構造化データの image・og:image にも入れない。
//   - alt は事実だけ（No product photo yet）。遊びの文言は画面の文字として出す。
// 作品ページ（templates/ip/index.html）にはビルド時に NO_PHOTO_CLIENT_JS を差し込み、商品ページ（scripts/build-item-pages.mjs）は
// noPhotoHtml をそのまま使う。どちらも同じ関数なので、同じ品にはいつも同じ言い回しが出る。

export const NO_PHOTO_KINDS = ["photoshoot", "mission", "box", "shy"];

export const NO_PHOTO_TEXT = {
  en: {
    photoshoot: "On a Photoshoot!",
    mission: "Out on a Mission",
    box: "Still in the Box",
    shy: "Camera-Shy",
    alt: "No product photo yet",
    note: "This item is real — we just don't have a photo we can show yet. The details below come from the linked source.",
    source: "See the source ›",
  },
  ja: {
    photoshoot: "ただいま撮影中！",
    mission: "ただいま冒険に出ています",
    box: "まだ箱の中です",
    shy: "ちょっと照れ屋みたい",
    alt: "商品写真はまだありません",
    note: "品は実在します。お見せできる写真がまだ無いだけです。下の情報は、リンク先の出典にもとづいています。",
    source: "出典を見る ›",
  },
};

/** sku_id から決まった1種類（同じ sku_id ならいつも同じ） */
export function noPhotoKind(sku) {
  let h = 0;
  for (const c of String(sku)) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return NO_PHOTO_KINDS[h % NO_PHOTO_KINDS.length];
}

/**
 * 代わりの表示の HTML。
 * opts.full: 説明とリンクも出す（商品ページ・詳細パネル）。opts.parts: true なら { art, note } を分けて返す（パネル用）。
 * opts.sourceUrl: 出典（http(s) のときだけリンクにする）。opts.esc: HTML のエスケープ関数。
 */
export function noPhotoHtml(sku, lang, opts) {
  const o = opts || {};
  const esc = o.esc || ((s) => String(s));
  const T = NO_PHOTO_TEXT[lang === "ja" ? "ja" : "en"];
  const kind = noPhotoKind(sku);
  const art = `<div class="nophoto np-${kind}"><img class="np-icon" src="/no-photo/${kind}.svg" alt="${esc(T.alt)}" width="120" height="120" loading="lazy"><span class="np-title">${esc(T[kind])}</span></div>`;
  if (!o.full && !o.parts) return art;
  const src = /^https?:\/\//.test(o.sourceUrl || "") ? o.sourceUrl : "";
  const note = `<div class="np-more"><p class="np-note">${esc(T.note)}</p>${src ? `<a class="np-src" href="${esc(src)}" target="_blank" rel="noopener nofollow" data-out="source">${esc(T.source)}</a>` : ""}</div>`;
  return o.parts ? { art, note } : art + note;
}

/** 写真のURLが「写真なし」の印（サイト自前の代わりの図・旧い紋章）か */
export const NO_PHOTO_URL_RE = /(^|\/)(kh-fallback-logo\.png|no-photo\.svg|no-photo\/[a-z]+\.svg)$/;

// 作品ページの <script> に差し込む、ブラウザ用の同じ関数
export const NO_PHOTO_CLIENT_JS = [
  `const NO_PHOTO_KINDS = ${JSON.stringify(NO_PHOTO_KINDS)};`,
  `const NO_PHOTO_TEXT = ${JSON.stringify(NO_PHOTO_TEXT)};`,
  noPhotoKind.toString(),
  noPhotoHtml.toString(),
].join("\n");
