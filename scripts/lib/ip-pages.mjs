// 作品ページ（カタログ・出品チェック）を「共通の本体（templates/ip/）＋作品設定」から作る（2026-11-11、段階1）。
//
// 本体の中の {{...}} を差し替える：
//   {{ip}} {{path}} {{slug}} {{url}} {{name_en}} {{name_ja}}   data/ips.csv の値
//   {{fallback_image}}   写真が無いときの代わりの絵（ip-config/<ip>/page.json の fallbackImage。既定は /no-photo.svg）
//   {{no_photo_re}} {{no_photo_js}}   写真のない商品の代わりの表示（scripts/lib/no-photo.mjs、2026-11-30〜）
//   {{en.KEY}} {{ja.KEY}}   画面の文言。ip-config/<ip>/strings.json に無ければ defaultStrings() の既定（作品名から作る）
//   {{file:NAME}}           ip-config/<ip>/NAME の中身。無ければ DEFAULT_FILES の既定（多くは空＝その機能は出ない）
//   {{faqLd}}               「このサイトについて」の FAQ から作る構造化データ（ip-config に faq-ld.json があればそれ）
//   {{coverageNote}}        coverage=partial の作品だけ、冒頭に出す1行
//   文言の中の {count} は、その作品の掲載件数（src/data/catalog.json、build:data の出力）に置き換える（2026-11-12〜）。
//   「公式もファンメイドも」のように、ファンメイドがある作品だけで言える文は、件数を見て切り替える（fact1）。
// 差し込む値はそのまま入れる（エスケープしない）。strings.json の ja の値は JS の '...' の中に入るので、
// ' と改行を含めないこと（validateIpConfig が確かめる）。
import { brandOnlySet } from "./listing-scope.mjs";
import { NO_PHOTO_CLIENT_JS, NO_PHOTO_URL_RE } from "./no-photo.mjs";
import { FAN_MADE_NOTE_EN, FAN_MADE_NOTE_JA } from "./fan-note.mjs";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_FALLBACK_IMAGE, ROOT, joinList } from "./ips.mjs";

export const ORIGIN = "https://merchgraph.app";

export function defaultStrings(x) {
  const n = x.name.en;
  const nj = x.name.ja;
  const rightsAnd = joinList(x.rights.en, "en", "and") || `the rights holders of ${n}`;
  const rightsOr = joinList(x.rights.en, "en", "or") || `the rights holders of ${n}`;
  const rightsJa = joinList(x.rights.ja, "ja", "and") || `${nj}の権利者`;
  const rightsJaYa = joinList(x.rights.ja, "ja", "or") || `${nj}の権利者`;
  const rightsJaSlash = joinList(x.rights.ja, "ja", "slash") || `${nj}の権利者`;
  return {
    en: {
      // 文面は「発見」を主軸に（2026-11-12、claude/文面の書き直し_発見を主軸に_UIUX依頼_2026-11-12.md）。
      // en の値は JS の '...' の中にも入るので、アポストロフィは ’ を使う。
      pageTitle: `${n} merch catalog: official items, release prices, how to buy | Merchgraph`,
      description: `{count} ${n} items, each with its maker, release price, official status and where to get it now. Sourced and independent. Not a store.`,
      ogDescription: `{count} ${n} items, each with its maker, release price, official status and where to get it now. Sourced and independent. Not a store.`,
      heroTitle: `${n} merch you’ve never seen.`,
      heroLede: `Official ${n} merch from Japan and overseas. See what each one cost at release and how to get it today.`,
      searchPlaceholder: "e.g. plush, figure",
      aboutP1: `An independent catalog of ${n} merchandise. It isn’t a store. Each item page says what the item is, whether it’s officially licensed, what it cost at release, and where people find it now, with a link to the source of every fact.`,
      aboutP2: `${n} merch comes out in Japan and overseas, and much of it is sold in one country only. This catalog gives each item a page, with its Japanese name so you can search for it.`,
      aboutKhQ: `What is ${n}?`,
      aboutKhA: x.tagline.en,
      aboutProxyA: `Most Japanese shops and marketplaces (Mercari, Yahoo Auctions, many official stores) only ship inside Japan. A shipping proxy is a paid service (<a href="https://buyee.jp/" target="_blank" rel="noopener">Buyee</a> and <a href="https://zenmarket.jp/en/" target="_blank" rel="noopener">ZenMarket</a> are two well-known ones) that buys the item on your behalf with a Japanese address, then forwards it to you. They add a service fee plus international shipping on top of the item's price. We're NOT affiliated with either. This isn't something we do ourselves; we just point you to where an item shows up and let you take it from there.`,
      legal1: `An independent fan project. Not affiliated with, endorsed or sponsored by ${rightsAnd}, or any maker, shop, marketplace or shipping service mentioned here. Nothing is sold on this site.`,
      legal2: `${n} and all related names, characters, logos and artwork belong to their respective owners. Product photos are shown only to identify items, with their source credited. Fan-made items are labelled separately from official merchandise. Prices and availability are for reference and may be out of date.`,
      gamePackageCredit: "Official product packaging",
      giftOpen: `Looking for a gift for a ${n} fan?`,
      acqx_fan: FAN_MADE_NOTE_EN,
      musicDefault: "♪ Play music",
      shareText: `Did you know this ${n} item exists?`,
      coverageNote: `Only some ${n} items are listed so far: the ones we could confirm from official sources.`,
      // 出品チェック（check.html）
      checkDescription: `Found a ${n} item on Mercari, Yahoo! Auctions or Suruga-ya? Paste the listing title to see which official item it is, what the condition words mean, signs of a bootleg, and how the price compares to the original.`,
      titlePh: "Paste the listing title here",
      how1: `The title is matched against a catalog of ${n} merchandise, every entry linked to its source.`,
      vNoneText: `It may not be ${n} merchandise, or it isn't in the catalog yet. If you know what it is, tell us via GitHub and we'll add it.`,
      unofficialNote: FAN_MADE_NOTE_EN,
      checkLegal2: `${n} and all related names, characters, logos and artwork belong to their respective owners. Results are for reference only and are not a guarantee of authenticity; always check with the seller before buying.`,
    },
    ja: {
      pageTitle: `${nj}のグッズ一覧：定価と入手方法｜Merchgraph`,
      description: `${nj}のグッズ{count}件を掲載。メーカー、発売時の定価、公式品かどうか、いまの入手方法が分かります。出典つき。販売サイトではありません。`,
      heroTitle: `<span class="nw">まだ見たことのない</span><span class="nw">${nj}の</span><span class="nw">グッズを。</span>`,
      heroLede: `日本と海外の${nj}の公式グッズを掲載しています。発売時の定価と、いまの入手方法が分かります。`,
      searchPlaceholder: "例：ぬいぐるみ、フィギュア",
      aboutP1: `${nj}のグッズを集めた、独立運営のカタログです。販売はしていません。商品ごとに、何の商品か、公式品かどうか、発売時の定価、いまの入手方法を、出典のリンクつきで掲載しています。`,
      aboutP2: `${nj}のグッズは日本と海外で発売されていて、片方の国でしか売られないものも多くあります。1点ずつ、発売時の情報と出典を掲載しています。`,
      aboutKhQ: `${nj}とは？`,
      aboutKhA: x.tagline.ja,
      aboutProxyA: `メルカリやヤフオク!、公式ショップなど、日本のショップやフリマの多くは海外へ発送していません。そこで海外のファンがよく使うのが、日本の住所で代わりに購入し、海外へ転送してくれる有料の代行サービスです（<a href="https://buyee.jp/" target="_blank" rel="noopener">Buyee</a>や<a href="https://zenmarket.jp/en/" target="_blank" rel="noopener">ZenMarket</a>など）。商品代金のほかに、代行手数料と国際送料がかかります。当サイトはこれらのサービスと提携しておらず、購入や代行も行っていません。商品が出品されている場所をご案内しているだけです。`,
      legal1: `当サイトはファンが運営する非公式のプロジェクトです。${rightsJa}、およびサイト内で紹介しているメーカー・ショップ・フリマサイト・代行サービスとは一切関係がなく、提携・公認・協賛を受けていません。当サイトでは商品を販売していません。`,
      legal2: `「${nj}」および関連する名称、キャラクター、ロゴ、イラスト等の権利は、各権利者に帰属します。商品画像は商品を識別する目的に限り、出典を明記して掲載しています。ファンメイドの商品は、公式グッズと区別して表示しています。価格や入手状況は参考情報で、最新ではない場合があります。`,
      gamePackageCredit: "公式パッケージ画像",
      giftOpen: `${nj}好きな人へのプレゼントを探していますか？`,
      acqx_fan: FAN_MADE_NOTE_JA,
      shareText: `こんな${nj}のグッズ、知ってた？`,
      coverageNote: "この作品は一部の商品のみ収録しています（公式の情報源から確認できたもの）。",
      titlePh: "ここに出品タイトルを貼り付け",
      how1: `出品タイトルを、出典付きの${nj} グッズのカタログと照らし合わせます。`,
      vNoneText: `${nj}のグッズではないか、まだカタログに載っていない商品かもしれません。ご存じの商品でしたら、GitHubでお知らせください。`,
      unofficialNote: FAN_MADE_NOTE_JA,
      checkLegal2: `「${nj}」および関連する名称、キャラクター、ロゴ、イラスト等の権利は、各権利者に帰属します。チェック結果は参考情報で、本物であることを保証するものではありません。購入の前に、必ず出品者に確認してください。`,
    },
  };
}

// 作品設定に無いときの部品。空のものは「その機能を出さない」。
export const DEFAULT_FILES = {
  "watermark.css": "",
  "shelf.html": "",
  "shelf-script.html": "",
  "seasons.js": "const SEASONS = [];",
  "tracks.js": "const DEFAULT_TRACKS = [];",
  "gift-chars.js": "const GIFT_CHARS = [\n  ['', null, null],\n];",
  "ja-aliases.js": `const JA_ALIASES = {
  'ぬいぐるみ': 'plush', 'フィギュア': 'figure', 'Tシャツ': 'tee', 'パーカー': 'hoodie',
  'キーホルダー': 'key', 'バッグ': 'bag', 'トート': 'tote', 'ネックレス': 'necklace', 'リング': 'ring', 'ピンズ': 'pin',
  '一番くじ': 'ichiban kuji', 'くじ': 'kuji', 'サントラ': 'soundtrack', '画集': 'art', 'ファンパック': 'funko',
};`,
  "check-examples.html": "",
  "check-examples.js": "const EXAMPLES = [];",
};

const PLACEHOLDER = /\{\{([A-Za-z0-9_.:\-]+)\}\}/g;

function htmlText(s) {
  return String(s).replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
}

// FAQ の構造化データ：本体の「このサイトについて」の <details> から作る（文と構造化データがずれないように）
export function faqLdFrom(html) {
  const about = html.slice(html.indexOf('<section class="about"'), html.indexOf("</section>", html.indexOf('<section class="about"')));
  const qa = [...about.matchAll(/<details[^>]*>\s*<summary[^>]*>([\s\S]*?)<\/summary>\s*<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => ({
    "@type": "Question",
    name: htmlText(m[1]),
    acceptedAnswer: { "@type": "Answer", text: htmlText(m[2]) },
  }));
  // Python の json.dumps と同じ区切り（": " と ", "）、日本語・記号はそのまま
  return JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: qa })
    .replace(/"(,|:)(?=["{[\d])/g, (m, c) => `"${c} `)
    .replace(/(\}|\]),(?=[{"[])/g, "$1, ")
    .replace(/\\u([0-9a-f]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
}

// 作品ごとの掲載件数と、ファンメイド（official=false）の件数。build:data の出力から数える。無ければ null
let catalogCache;
export function catalogCounts(ip) {
  if (catalogCache === undefined) {
    const p = join(ROOT, "src/data/catalog.json");
    catalogCache = existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
  }
  if (!catalogCache) return { total: null, fanMade: null };
  // brand_only の品（data/listing_scope.csv）は作品の件数に数えない（2026-11-30〜）
  const brandOnly = brandOnlySet(ROOT);
  const rows = catalogCache.filter((r) => r.ip === ip && !brandOnly.has(r.sku_id));
  return { total: rows.length, fanMade: rows.filter((r) => String(r.official) === "false").length };
}

export function pageVars(x, cfg, counts = catalogCounts(x.ip)) {
  const def = defaultStrings(x);
  const strings = {
    en: { ...def.en, ...cfg.strings.en },
    ja: { ...def.ja, ...cfg.strings.ja },
  };
  // 作品ページの「✓」の5つ（2026-11-12〜）。ファンメイドが載っていない作品では「ファンメイド」と書かない。
  // 5つ目の「販売はしていません」は、11/5 に Marley が ✓ の行に足すと決めたもの（2026-11-13 の文面の書き直しでも残すと決定）
  const fan = counts.fanMade > 0;
  Object.assign(strings.en, { fact1: fan ? "Official and fan-made" : "Official items", fact2: "Release price", fact3: "How to get it", fact4: "Every source linked", fact5: "Nothing is sold here" }, cfg.strings.en.fact1 ? { fact1: cfg.strings.en.fact1 } : {});
  Object.assign(strings.ja, { fact1: fan ? "公式もファンメイドも" : "公式グッズ", fact2: "発売時の定価", fact3: "入手方法", fact4: "すべて出典つき", fact5: "販売はしていません" }, cfg.strings.ja.fact1 ? { fact1: cfg.strings.ja.fact1 } : {});
  // {count}：件数（数字は手で書かず、データから差し込む）。件数が分からないときは数字を出さない文にする
  for (const lang of ["en", "ja"]) {
    for (const [k, v] of Object.entries(strings[lang])) {
      if (typeof v !== "string" || !v.includes("{count}")) continue;
      strings[lang][k] = counts.total != null
        ? v.replaceAll("{count}", counts.total.toLocaleString("en-US"))
        : v.replace(/\{count\} ?/g, "").replace(/グッズ件を/g, "グッズを").replace(/、件を/g, "、");
    }
  }
  const vars = {
    ip: x.ip,
    path: x.path,
    slug: x.path.replace(/^\/|\/$/g, ""),
    url: ORIGIN + x.path,
    name_en: x.name.en,
    name_ja: x.name.ja,
    fallback_image: cfg.page?.fallbackImage || DEFAULT_FALLBACK_IMAGE,
    card_style: cfg.design?.cardStyle || "plain",
    // デザインシートで足すフォント（Google Fonts の css2 の指定。例 "family=Rye&text=WANTED"）。使う作品のページだけ読み込む
    design_fonts: (cfg.design?.fonts || []).map((f) => `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${f}&display=swap">`).join("\n"),
  };
  // 写真のない商品の代わりの表示（2026-11-30〜、scripts/lib/no-photo.mjs）
  vars.no_photo_re = NO_PHOTO_URL_RE.toString();
  vars.no_photo_js = NO_PHOTO_CLIENT_JS;
  return { strings, vars, files: { ...DEFAULT_FILES, ...cfg.files } };
}

export function renderIpPage(template, x, cfg, { file = "page", extra = {} } = {}) {
  const { strings, vars: base, files } = pageVars(x, cfg);
  // extra: ビルド時にデータから作る差し込み（例: static_items＝JavaScript が動かないとき用の商品の一覧）
  const vars = { static_items: "", ...base, ...extra };
  const partial = x.coverage === "partial";
  const coverageNote = partial
    ? `    <p class="coverage-note" data-i18n="coverageNote" style="font-size:13px;color:var(--ink-soft);margin:0 0 10px">${strings.en.coverageNote}</p>\n`
    : "";
  const missing = [];
  const out = template.replace(PLACEHOLDER, (m, key) => {
    if (key === "faqLd") return m; // 2回目に作る
    if (key === "coverageNote") return coverageNote;
    if (key === "coverageNoteJa") return partial ? `\n    coverageNote: '${strings.ja.coverageNote}',` : "";
    if (key in vars) return vars[key];
    const [ns, k] = key.includes(":") ? key.split(/:(.*)/s) : key.split(/\.(.*)/s);
    if (key.startsWith("file:") && k in files) return files[k];
    if ((ns === "en" || ns === "ja") && k in strings[ns]) return strings[ns][k];
    missing.push(key);
    return m;
  });
  if (missing.length) throw new Error(`${file}: 差し込む値がありません: ${[...new Set(missing)].join(", ")}`);
  if (!out.includes("{{faqLd}}")) return out;
  const ld = cfg.files["faq-ld.json"] ?? faqLdFrom(out);
  return out.replace("{{faqLd}}", ld);
}

/** 作品設定の中身を確かめる（validate-data.mjs と テストが使う）。問題の文の配列を返す。 */
export function validateIpConfig(x, cfg) {
  const errs = [];
  for (const [k, v] of Object.entries(cfg.strings.ja ?? {})) {
    if (/['\n]/.test(v)) errs.push(`ip-config/${x.ip}/strings.json: ja.${k} に ' か改行があります（JS の '...' の中に入るため使えません）`);
  }
  for (const [k, v] of Object.entries(cfg.strings.en ?? {})) {
    if (/<script/i.test(v)) errs.push(`ip-config/${x.ip}/strings.json: en.${k} に <script があります`);
  }
  // デザインシート（docs/IP_DESIGN.md）。公開中の作品は必須。王冠型は KH 専用
  // カードの形と、その形を使ってよい作品（作品ごとに作った形は、ほかの作品に流用しない）
  const CARD_STYLE_OWNER = { plain: null, crown: "kingdom-hearts", kifuda: "kimetsu-no-yaiba", wanted: "one-piece", orb: "dragon-ball" };
  const CARD_STYLES = Object.keys(CARD_STYLE_OWNER);
  if (x.status === "live" && !cfg.design) errs.push(`ip-config/${x.ip}/design.json がありません（公開する作品はデザインシートが必要です。docs/IP_DESIGN.md）`);
  if (cfg.design) {
    const d = cfg.design;
    if (!CARD_STYLES.includes(d.cardStyle)) errs.push(`ip-config/${x.ip}/design.json: cardStyle は ${CARD_STYLES.join(" / ")} のどれかにしてください（いま: ${d.cardStyle}）`);
    const owner = CARD_STYLE_OWNER[d.cardStyle];
    if (owner && owner !== x.ip) errs.push(`ip-config/${x.ip}/design.json: cardStyle "${d.cardStyle}" は ${owner} 専用です${d.cardStyle === "crown" ? "（Kingdom Hearts 専用）" : ""}`);
    for (const f of d.fonts || []) if (!/^family=[A-Za-z0-9+:;@,.&=]+$/.test(f)) errs.push(`ip-config/${x.ip}/design.json: fonts の指定が読めません: ${f}`);
    if (!["draft", "approved"].includes(d.status)) errs.push(`ip-config/${x.ip}/design.json: status は draft か approved にしてください`);
    // 2026-11-12 より後に公開する作品は、デザインが決まって（approved）から status=live にする。
    // それ以前に公開済みの作品（鬼滅の刃・ONE PIECE）は、決まるまで draft のまま（既定の plain カード）で出しておける。
    const grandfathered = x.launched && x.launched <= "2026-11-12";
    if (x.status === "live" && d.status !== "approved" && !grandfathered && x.ip !== "kingdom-hearts") {
      errs.push(`ip-config/${x.ip}/design.json: デザインが未承認（draft）のまま公開しようとしています。Marley の承認後に status を approved にしてください`);
    }
  }
  for (const f of Object.keys(cfg.files)) {
    if (!(f in DEFAULT_FILES) && !["faq-ld.json", "page.json", "shelf.json"].includes(f)) errs.push(`ip-config/${x.ip}/${f}: 知らないファイルです（使える名前: ${Object.keys(DEFAULT_FILES).join(", ")}, faq-ld.json, page.json, shelf.json）`);
  }
  return errs;
}
