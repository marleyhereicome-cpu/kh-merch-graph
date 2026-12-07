// data/*.csv を検証するスクリプト。依存パッケージなしで動く。
// 実行: node scripts/validate-data.mjs

import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCsv as loadCsvShared, parseCsv } from "./lib/csv.mjs";
import { loadFxRates, deriveMsrpJpy, currencyOf } from "./lib/fx.mjs";
import { IP_COVERAGES, IP_STATUSES, loadIpConfig, loadIps } from "./lib/ips.mjs";
import { validateIpConfig } from "./lib/ip-pages.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
// VALIDATE_DATA_DIR で別のフォルダを検証できる（テスト用。2026-11-15）
const DATA_DIR = process.env.VALIDATE_DATA_DIR || join(__dirname, "..", "data");

// docs/SPEC.md 2章で定義されている必須列
const SCHEMAS = {
  "product_lines.csv": [
    "line_id", "ip", "name_ja", "name_en", "aliases", "maker",
    "line_type", "acquisition_type", "release_date", "source_url", "notes",
  ],
  "catalog.csv": [
    "sku_id", "line_id", "ip", "character", "character_en", "name_ja",
    "name_en", "aliases", "variant", "design_variants", "msrp_jpy",
    "price_basis", "acquisition_type", "currency", "design_count",
    "set_components", "bonus_of", "availability_hint", "availability_confidence",
    "typical_channels", "region", "platform", "edition",
    "width_mm", "height_mm", "depth_mm", "weight_g", "jan", "isbn", "catalog_number",
    "official", "rerelease_dates", "source_url", "verified", "notes", "price_local",
  ],
  "condition_lexicon.csv": [
    "term_ja", "variants", "term_en", "meaning_en", "price_effect", "risk_flag",
  ],
  "bootleg_patterns.csv": ["line_id", "pattern", "message_en", "source_url"],
  "events.csv": [
    "date", "ip", "event_type", "title_en", "affected_lines", "source_url",
  ],
  "eval_listings.csv": [
    "listing_title", "listing_desc", "price_jpy", "expected_sku_id",
    "expected_conditions",
  ],
  "proxy_rates.csv": [
    "proxy", "fee_type", "fee_value", "shipping_method", "dest_country",
    "weight_from_g", "weight_to_g", "shipping_jpy", "duty_note", "updated",
    "source_url",
  ],
  "other_ip_keywords.csv": ["keyword", "ip", "notes"],
  "channels.csv": [
    "channel_name", "channel_type", "country", "search_url_template",
    "proxy_required", "source_url",
  ],
  "coverage_sample.csv": ["listing_title", "lang", "platform", "price", "currency", "collected"],
  "out_of_scope_keywords.csv": ["keyword", "reason", "message_en", "notes"],
  "ip_terms.csv": ["ip", "term_ja", "variants", "term_en", "term_type", "notes"],
  "fx_rates.csv": ["currency", "jpy_per_unit", "as_of", "source_url", "notes"],
  // 消えた・変わった URL の転送表（2026-11-10）。Web版の Worker が from_path を to_path へ 301 で転送する。
  "redirects.csv": ["from_path", "to_path", "note"],
  // 作品マスタ（2026-11-11）。ハブ・作品ページ・商品ページ・sitemap・MCP の対応作品一覧が読む。
  "ips.csv": ["ip", "path", "status", "coverage", "sort", "name_en", "name_ja", "alt_en", "alt_ja", "aliases", "tagline_en", "tagline_ja", "rights_holders_en", "rights_holders_ja", "accent", "launched", "images", "banner", "path_aliases"],
  // 掲載の範囲（2026-11-30〜）。scope=brand_only の品は作品のページに出さず、ブランドのページにだけ出す（scripts/lib/listing-scope.mjs）。
  "listing_scope.csv": ["sku_id", "scope", "reason", "date"],
  // notes の作業の記録（2026-12-03〜）。catalog.csv・product_lines.csv の notes には利用者に見せてよい文だけを書き、
  // 作業の記録（いつ・どのセッションが・何を直したか、出典の確認メモ、画像URL）はこちらに書く。Web版・MCP には出さない。
  "notes_history.csv": ["key", "file", "date", "label", "text"],
};

// notes に作業の記録が混ざっていたら知らせる（2026-12-03〜）。"warning" は警告（無人マージを止めない）、"error" にするとエラー。
// 日付で自動には切り替えない（切り替えるときは、この1行を書き換える）。
const NOTES_WORK_LOG_LEVEL = "warning";
const NOTES_WORK_LOG_PATTERNS = [
  [/\[\d{4}-\d{2}-\d{2}/, "[YYYY-MM-DD"],
  [/第\d+便/, "第N便"],
  [/画像[:：]/, "画像:"],
  [/セッションで判断/, "セッションで判断"],
  [/推測値/, "推測値"],
];

// 列の値がSPEC.mdで定義された選択肢のいずれかであることを確認する。
const ENUMS = {
  "product_lines.csv": {
    acquisition_type: [
      "retail", "kuji", "prize", "capsule", "blind", "bonus", "furoku",
      "event", "novelty", "set", "western_license", "jp_collab", "game", "book", "music",
    ],
  },
  "catalog.csv": {
    price_basis: [
      "msrp", "draw_price", "capsule_price", "box_price", "bundle_price",
      "set_price", "estimated", "none", "",
    ],
    acquisition_type: [
      "retail", "kuji", "prize", "capsule", "blind", "bonus", "furoku",
      "event", "novelty", "set", "western_license", "jp_collab", "game", "book", "music", "",
    ],
    availability_hint: [
      "jp_retail_new", "jp_secondhand_only", "western_official",
      "event_only", "discontinued", "unknown", "",
    ],
    availability_confidence: ["confirmed", "estimated", ""],
    region: ["JP", "NA", "EU", "ASIA", "GLOBAL"],
    platform: [
      "PS2", "PS3", "PS4", "PS5", "Switch", "Switch2", "XboxOne", "XboxSeries", "PC",
      "3DS", "DS", "PSP", "GBA", "Mobile", "",
    ],
    edition: ["standard", "limited", "collectors", "remix", "collection", "digital", ""],
    // 真偽値は小文字の true / false だけ（"TRUE" 等は不可）。サーバーは大文字小文字を区別せず読むが、
    // 2026-10-13 に大文字 TRUE の公式品29件が「Fan-made」と表示された事故を繰り返さないため、データ側でも統一する。
    official: ["true", "false"],
    verified: ["true", "false"],
  },
  "channels.csv": {
    channel_type: ["new", "secondhand", "proxy", "western"],
    proxy_required: ["yes", "no"],
  },
  "out_of_scope_keywords.csv": {
    reason: ["cosplay", "bundle", "reserved_listing", "non_kh", "unofficial"],
  },
  "listing_scope.csv": {
    scope: ["brand_only", "withdrawn"],
  },
  "notes_history.csv": {
    file: ["catalog", "product_lines"],
  },
  "ip_terms.csv": {
    term_type: ["character", "faction", "world", "item", "keyblade", "song", "event", "other"],
  },
};

// ---------------------------------------------------------------------------
// 値の分布のチェック（KAI-004 型、2026-11-08）
// 主要列の値を数え、(1) 決まった語彙から外れた値、(2) 大文字小文字・空白・ハイフン・アンダースコアの違いだけの
// 「表記ゆれ疑い」（例: "Kingdom Hearts" と "kingdom-hearts"）を見つける。
// 依頼：claude/コーディングセッション引き継ぎ_カードの棚本番化とKAI-004チェック_2026-11-08.md（Python 版の設計を JS に移したもの）。
// - 語彙外の値は ENUMS の checkEnums が既にエラーにしているので、ここでは ip（作品）だけを見る。
// - 表記ゆれ疑いは警告（すぐには止めない）。
// - edition はゲーム行だけ（acquisition_type=game）。ゲーム機とソフトのセット（set で platform あり）も
//   これまでどおり認める。それ以外の行の edition は従来どおり警告（既存の2行があるため、エラーにはしていない）。

// カタログに入っている・入れる予定の作品＝作品マスタ（data/ips.csv）の ip（2026-11-11〜。それまではここに直書き）。
// 新しい作品に着手するときは data/ips.csv に1行足す（status=soon なら、ページは出ずにデータだけ入れられる）。
export const KNOWN_IPS = loadIps().map((x) => x.ip);
export const DISTRIBUTION_COLUMNS = ["ip", "official", "verified", "region", "acquisition_type", "price_basis", "availability_hint"];

const variantKey = (v) => String(v).trim().toLowerCase().replace(/[\s\-_]+/g, "");

/**
 * 行の配列（CSV を読んだもの）を受け取り、問題の一覧を返す。
 * 種類: unknown_ip（エラー）、possible_variant（警告）。
 */
export function checkValueDistributions(rows, columns = DISTRIBUTION_COLUMNS, knownIps = KNOWN_IPS) {
  const issues = [];
  for (const col of columns) {
    const counts = new Map();
    for (const r of rows) {
      const v = r[col] ?? "";
      if (v !== "") counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    if (col === "ip") {
      for (const [value, count] of counts) {
        if (!knownIps.includes(value)) issues.push({ type: "unknown_ip", column: col, value, count });
      }
    }
    const groups = new Map();
    for (const value of counts.keys()) {
      const k = variantKey(value);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(value);
    }
    for (const variants of groups.values()) {
      if (variants.length > 1) {
        variants.sort((a, b) => counts.get(b) - counts.get(a));
        issues.push({ type: "possible_variant", column: col, variants, counts: Object.fromEntries(variants.map((v) => [v, counts.get(v)])) });
      }
    }
  }
  return issues;
}

/**
 * 転送表（redirects.csv）の行を確かめる（2026-11-10）。エラーの文の配列を返す。
 * - from_path・to_path は / で始まる（to_path は https://merchgraph.app/... も可）
 * - from_path は重複しない。転送先がまた転送される（連鎖）のは不可
 * - from_path が今ある商品ページなら不可（その商品ページが見えなくなる）
 * - to_path が商品ページなら、その商品が今のカタログにあること
 * itemUrls: 今の商品ページの URL（/<作品>/item/<sku_id>）の集合
 */
export function checkRedirects(rows, itemUrls, itemPrefixes = ["/kingdomhearts/item/"]) {
  const errors = [];
  const seen = new Set();
  const froms = new Set(rows.map((r) => (r.from_path || "").trim()));
  rows.forEach((r, i) => {
    const at = `${i + 2}行目`;
    const from = (r.from_path || "").trim();
    const to = (r.to_path || "").trim().replace(/^https:\/\/merchgraph\.app(?=\/)/, "");
    if (!from.startsWith("/")) errors.push(`${at}: from_path は / で始めてください（"${from}"）`);
    if (!to.startsWith("/")) errors.push(`${at}: to_path は / か https://merchgraph.app/ で始めてください（"${r.to_path}"）`);
    if (seen.has(from)) errors.push(`${at}: from_path "${from}" が重複しています`);
    seen.add(from);
    if (from === to) errors.push(`${at}: 転送元と転送先が同じです（"${from}"）`);
    if (froms.has(to)) errors.push(`${at}: 転送先 "${to}" がまた転送されます。最終的な転送先を直接書いてください`);
    if (itemUrls.has(from)) errors.push(`${at}: from_path "${from}" は今ある商品ページです（転送すると見えなくなります）`);
    const toPath = to.split(/[?#]/)[0];
    if (itemPrefixes.some((p) => toPath.startsWith(p)) && !itemUrls.has(toPath)) {
      errors.push(`${at}: 転送先の商品ページ "${toPath}" がカタログにありません`);
    }
  });
  return errors;
}

/**
 * 作品マスタ（ips.csv）の行を確かめる（2026-11-11）。エラーの文の配列を返す。
 * ip・path の重複、status・coverage の値、path の形（/xxx/）、表示名に ' " < > & を含まないこと
 * （作品ページの JS の文字列や HTML にそのまま入るため）、別名のパスが他の作品のパスとぶつからないこと。
 */
export function checkIps(rows) {
  const errors = [];
  const seenIp = new Set();
  const seenPath = new Set();
  const paths = new Set(rows.map((r) => r.path));
  rows.forEach((r, i) => {
    const at = `${i + 2}行目（${r.ip || "?"}）`;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.ip || "")) errors.push(`${at}: ip は英小文字・数字・ハイフンで書いてください`);
    if (seenIp.has(r.ip)) errors.push(`${at}: ip が重複しています`);
    seenIp.add(r.ip);
    if (!/^\/[a-z0-9-]+\/$/.test(r.path || "")) errors.push(`${at}: path は /xxx/ の形で書いてください（"${r.path}"）`);
    if (seenPath.has(r.path)) errors.push(`${at}: path が重複しています`);
    seenPath.add(r.path);
    if (!IP_STATUSES.includes(r.status)) errors.push(`${at}: status は ${IP_STATUSES.join(" / ")} のどれか`);
    if (!IP_COVERAGES.includes(r.coverage)) errors.push(`${at}: coverage は ${IP_COVERAGES.join(" / ")} のどれか`);
    for (const k of ["name_en", "name_ja", "alt_en", "alt_ja", "tagline_en", "tagline_ja", "rights_holders_en", "rights_holders_ja"]) {
      if (/['"<>&]/.test(r[k] || "")) errors.push(`${at}: ${k} に ' " < > & は使えません（作品ページの文字列にそのまま入るため）`);
    }
    if (!r.name_en) errors.push(`${at}: name_en が空です`);
    if (r.status === "live" && !r.rights_holders_en) errors.push(`${at}: 公開する作品（status=live）は rights_holders_en が要ります`);
    for (const a of String(r.path_aliases || "").split("|").map((x) => x.trim()).filter(Boolean)) {
      if (!/^\/[a-z0-9-]+\/$/.test(a)) errors.push(`${at}: path_aliases の "${a}" は /xxx/ の形で書いてください`);
      if (paths.has(a)) errors.push(`${at}: path_aliases の "${a}" は別の作品の path です`);
    }
  });
  return errors;
}

function formatDistributionIssue(i) {
  if (i.type === "unknown_ip") {
    return `  ✗ ip="${i.value}"（${i.count}行）は登録されていない作品です。表記ゆれでなければ data/ips.csv に作品の行を足してください: ${KNOWN_IPS.join(", ")}`;
  }
  return `  ! ${i.column} に表記ゆれの疑いがあります: ${i.variants.map((v) => `"${v}"（${i.counts[v]}行）`).join(" / ")}`;
}

function checkEnums(filename, records) {
  const errors = [];
  const fields = ENUMS[filename];
  if (!fields) return errors;
  for (const [field, allowed] of Object.entries(fields)) {
    for (const r of records) {
      const v = r[field] ?? "";
      if (!allowed.includes(v)) {
        errors.push(
          `  ✗ ${field}="${v}" は不正な値です（${r.sku_id || r.line_id || r.channel_name || r.keyword}）。許可値: ${allowed.filter(Boolean).join(", ")}`
        );
      }
    }
  }
  return errors;
}

function loadCsv(filename) {
  return loadCsvShared(DATA_DIR, filename);
}

function checkHeader(filename, header, expected) {
  const errors = [];
  const missing = expected.filter((col) => !header.includes(col));
  if (missing.length > 0) {
    errors.push(`  ✗ 必須列が足りません: ${missing.join(", ")}`);
  }
  const extra = header.filter((col) => !expected.includes(col));
  if (extra.length > 0) {
    errors.push(`  ! SPEC.mdにない列があります（無視されます）: ${extra.join(", ")}`);
  }
  return errors;
}

function findDuplicates(records, key) {
  const seen = new Map();
  const dups = new Set();
  for (const r of records) {
    const v = r[key];
    if (!v) continue;
    if (seen.has(v)) dups.add(v);
    seen.set(v, true);
  }
  return [...dups];
}

function findEmptySourceUrl(records, header) {
  if (!header.includes("source_url")) return [];
  return records
    .map((r, i) => ({ i, r }))
    .filter(({ r }) => !r.source_url)
    .map(({ i, r }) => r.sku_id || r.line_id || r.listing_title || `row#${i + 2}`);
}

function main() {
  const files = readdirSync(DATA_DIR).filter((f) => f.endsWith(".csv"));
  let warningCount = 0;
  let errorCount = 0;

  console.log(`data/*.csv を検証します（${files.length} ファイル）\n`);

  const loaded = {};
  for (const filename of files) {
    console.log(`## ${filename}`);
    const expected = SCHEMAS[filename];
    const { header, records } = loadCsv(filename);
    loaded[filename] = { header, records };

    if (!expected) {
      console.log("  ! docs/SPEC.mdに定義がないファイルです（列チェックはスキップ）");
    } else {
      const headerErrors = checkHeader(filename, header, expected);
      if (headerErrors.length === 0) {
        console.log("  ✓ 列はSPEC.mdと一致しています");
      } else {
        headerErrors.forEach((e) => console.log(e));
        errorCount += headerErrors.filter((e) => e.includes("✗")).length;
        warningCount += headerErrors.filter((e) => e.includes("!")).length;
      }
    }

    console.log(`  行数: ${records.length}`);

    if (filename === "catalog.csv") {
      const dups = findDuplicates(records, "sku_id");
      if (dups.length > 0) {
        console.log(`  ✗ sku_id が重複しています: ${dups.join(", ")}`);
        errorCount += dups.length;
      }
    }
    if (filename === "listing_scope.csv") {
      const dups = findDuplicates(records, "sku_id");
      if (dups.length > 0) {
        console.log(`  ✗ sku_id が重複しています: ${dups.join(", ")}`);
        errorCount += dups.length;
      }
    }
    if (filename === "product_lines.csv") {
      const dups = findDuplicates(records, "line_id");
      if (dups.length > 0) {
        console.log(`  ✗ line_id が重複しています: ${dups.join(", ")}`);
        errorCount += dups.length;
      }
    }

    const emptySource = findEmptySourceUrl(records, header);
    if (emptySource.length > 0) {
      console.log(`  ! source_url が空の行があります: ${emptySource.join(", ")}`);
      warningCount += emptySource.length;
    }

    const enumErrors = checkEnums(filename, records);
    if (enumErrors.length > 0) {
      enumErrors.forEach((e) => console.log(e));
      errorCount += enumErrors.length;
    }

    console.log("");
  }

  // catalog.csv の line_id は、すべて product_lines.csv に行がなければならない（単発の単品商品も含む。SPEC.md 2.2）。
  // 行が無いと discover の line_type が null になり、Web版のカテゴリ絞り込みから漏れる（2026-10-13 に524行で発生）。
  if (loaded["catalog.csv"] && loaded["product_lines.csv"]) {
    const validLineIds = new Set(
      loaded["product_lines.csv"].records.map((r) => r.line_id)
    );
    const orphans = loaded["catalog.csv"].records.filter(
      (r) => !r.line_id || !validLineIds.has(r.line_id)
    );
    if (orphans.length > 0) {
      console.log("## catalog.csv ⇔ product_lines.csv の整合性");
      orphans.forEach((r) => {
        console.log(
          `  ✗ sku_id=${r.sku_id} の line_id="${r.line_id}" が product_lines.csv にありません（product_lines.csv に line_id・maker・line_type・source_url の行を足してください）`
        );
      });
      errorCount += orphans.length;
      console.log("");
    }
  }

  // notes に作業の記録が混ざっていないか（2026-12-03〜。NOTES_WORK_LOG_LEVEL で警告／エラーを切り替える）
  for (const [filename, keyCol] of [["catalog.csv", "sku_id"], ["product_lines.csv", "line_id"]]) {
    if (!loaded[filename]) continue;
    const hits = new Map();
    for (const rec of loaded[filename].records) {
      for (const [re, label] of NOTES_WORK_LOG_PATTERNS) {
        if (re.test(rec.notes || "")) {
          if (!hits.has(label)) hits.set(label, []);
          hits.get(label).push(rec[keyCol]);
        }
      }
    }
    const rows = new Set([...hits.values()].flat());
    if (rows.size > 0) {
      const mark = NOTES_WORK_LOG_LEVEL === "error" ? "✗" : "!";
      console.log(`## ${filename} の notes に作業の記録らしい言い回し（記録は data/notes_history.csv へ）`);
      for (const [label, keys] of hits) console.log(`  ${mark} 「${label}」: ${keys.length}行（例: ${keys.slice(0, 3).join(", ")}）`);
      if (NOTES_WORK_LOG_LEVEL === "error") errorCount += rows.size;
      else warningCount += rows.size;
      console.log("");
    }
  }

  // notes_history.csv：key が catalog.csv・product_lines.csv にあること、各行の列数（2026-12-03〜）
  if (loaded["notes_history.csv"]) {
    const keys = {
      catalog: new Set((loaded["catalog.csv"]?.records ?? []).map((r) => r.sku_id)),
      product_lines: new Set((loaded["product_lines.csv"]?.records ?? []).map((r) => r.line_id)),
    };
    const orphans = loaded["notes_history.csv"].records.filter((r) => keys[r.file] && !keys[r.file].has(r.key));
    const raw = parseCsv(readFileSync(join(DATA_DIR, "notes_history.csv"), "utf8"));
    const badWidth = raw.slice(1).map((r, i) => [i + 2, r.length]).filter(([, n]) => n !== raw[0].length);
    if (orphans.length > 0 || badWidth.length > 0) {
      console.log("## notes_history.csv と catalog.csv・product_lines.csv の対応");
      if (orphans.length > 0) console.log(`  ✗ catalog.csv・product_lines.csv に無い key があります: ${orphans.slice(0, 10).map((r) => `${r.file}:${r.key}`).join(", ")}${orphans.length > 10 ? ` ほか${orphans.length - 10}件` : ""}`);
      if (badWidth.length > 0) console.log(`  ✗ 列の数が見出しと違う行があります（行番号:列数）: ${badWidth.slice(0, 10).map(([l, n]) => `${l}:${n}`).join(", ")}`);
      errorCount += orphans.length + badWidth.length;
      console.log("");
    }
  }

  // listing_scope.csv の sku_id は catalog.csv にある品だけ（2026-11-30〜）
  if (loaded["listing_scope.csv"] && loaded["catalog.csv"]) {
    const skuIds = new Set(loaded["catalog.csv"].records.map((r) => r.sku_id));
    const orphans = loaded["listing_scope.csv"].records.filter((r) => !skuIds.has(r.sku_id));
    if (orphans.length > 0) {
      console.log("## listing_scope.csv と catalog.csv の対応");
      console.log(`  ✗ catalog.csv に無い sku_id があります: ${orphans.map((r) => r.sku_id || "(空)").join(", ")}`);
      errorCount += orphans.length;
      console.log("");
    }
  }

  // eval_listings.csv の expected_sku_id が catalog.csv に存在するか（NONE・空欄は対象外）
  if (loaded["eval_listings.csv"] && loaded["catalog.csv"]) {
    const validSkuIds = new Set(
      loaded["catalog.csv"].records.map((r) => r.sku_id)
    );
    const orphans = loaded["eval_listings.csv"].records.filter(
      (r) =>
        r.expected_sku_id &&
        r.expected_sku_id !== "NONE" &&
        !validSkuIds.has(r.expected_sku_id)
    );
    if (orphans.length > 0) {
      console.log("## eval_listings.csv ⇔ catalog.csv の整合性");
      orphans.forEach((r) => {
        console.log(
          `  ✗ expected_sku_id="${r.expected_sku_id}" が catalog.csv にありません（listing_title: ${r.listing_title}）`
        );
      });
      errorCount += orphans.length;
      console.log("");
    }
  }

  // catalog.csv の価格と通貨（SPEC.md 2.2）:
  // - JPY 以外の行は、現地通貨の定価を price_local に入れる（msrp_jpy は円換算。ビルド時に計算し直す）
  // - currency のレートが data/fx_rates.csv に無い・price_local が無い／数でない → エラー（本番の円換算が空欄になる）
  // - CSV の msrp_jpy が現在のレートでの円換算と違う → 警告（npm run fx:apply で揃う。本番はビルド時に正しく計算される）
  if (loaded["catalog.csv"] && loaded["fx_rates.csv"]) {
    const rates = loadFxRates(DATA_DIR);
    const fxErrors = [];
    const stale = [];
    const jpyWithLocal = [];
    for (const r of loaded["catalog.csv"].records) {
      if (currencyOf(r) === "JPY") {
        if (r.price_local) jpyWithLocal.push(r.sku_id);
        continue;
      }
      const { msrp_jpy, problem } = deriveMsrpJpy(r, rates);
      if (problem) fxErrors.push(`${r.sku_id}: ${problem}`);
      else if (msrp_jpy !== r.msrp_jpy) stale.push(r.sku_id);
    }
    if (fxErrors.length > 0 || stale.length > 0 || jpyWithLocal.length > 0) {
      console.log("## catalog.csv の価格と通貨");
      fxErrors.forEach((e) => console.log(`  ✗ ${e}`));
      if (stale.length > 0) {
        console.log(`  ! msrp_jpy が現在のレートでの円換算と違う外貨行が ${stale.length} 行あります（npm run fx:apply で揃います）: ${stale.join(", ")}`);
      }
      if (jpyWithLocal.length > 0) {
        console.log(`  ! currency=JPY なのに price_local が入っている行があります（price_local は外貨の行だけで使います）: ${jpyWithLocal.join(", ")}`);
      }
      errorCount += fxErrors.length;
      warningCount += (stale.length > 0 ? 1 : 0) + (jpyWithLocal.length > 0 ? 1 : 0);
      console.log("");
    }
  }

  // catalog.csv 内の参照・ゲーム行の設計ルール
  if (loaded["catalog.csv"]) {
    const rows = loaded["catalog.csv"].records;
    const skuIds = new Set(rows.map((r) => r.sku_id));
    const lineIds = new Set((loaded["product_lines.csv"]?.records ?? []).map((r) => r.line_id));
    const problems = [];
    const warns = [];

    const lineIpById = new Map((loaded["product_lines.csv"]?.records ?? []).map((r) => [r.line_id, r.ip]));
    for (const r of rows) {
      // ip は必須で、所属ラインの ip と一致させる（空欄だと discover / IPアンカー判定から漏れる）
      if (!r.ip) problems.push(`${r.sku_id}: ip が空欄です`);
      else if (lineIpById.get(r.line_id) && lineIpById.get(r.line_id) !== r.ip) {
        problems.push(`${r.sku_id}: ip="${r.ip}" が所属ライン(${r.line_id})の ip="${lineIpById.get(r.line_id)}" と異なります`);
      }
      // bonus_of は sku_id か line_id を指す
      if (r.bonus_of && !skuIds.has(r.bonus_of) && !lineIds.has(r.bonus_of)) {
        problems.push(`${r.sku_id}: bonus_of="${r.bonus_of}" が sku_id / line_id にありません`);
      }
      // set_components（限定版本体・複数タイトルのセット）は同梱商品の sku_id
      if (r.set_components) {
        for (const c of r.set_components.split("|").map((s) => s.trim()).filter(Boolean)) {
          if (!skuIds.has(c)) problems.push(`${r.sku_id}: set_components の "${c}" が sku_id にありません`);
        }
      }
      // availability_confidence は availability_hint が決まっているときだけ意味を持つ
      if (r.availability_confidence && (!r.availability_hint || r.availability_hint === "unknown")) {
        warns.push(`${r.sku_id}: availability_confidence があるのに availability_hint が未確定です`);
      }
      // ゲームソフト行・ゲーム機/ソフトのセット行: <title>-<platform>-<edition>-<region>、platform/edition 必須
      if (r.acquisition_type === "game" || (r.acquisition_type === "set" && (r.platform || r.edition))) {
        if (!r.platform || !r.edition) {
          problems.push(`${r.sku_id}: ゲーム行には platform と edition が必要です`);
        } else {
          const suffix = `-${r.platform.toLowerCase()}-${r.edition}-${(r.region || "JP").toLowerCase()}`;
          if (!r.sku_id.endsWith(suffix)) {
            problems.push(`${r.sku_id}: sku_id は <title>${suffix} の形式にしてください`);
          }
        }
      } else if (r.platform || r.edition) {
        if (r.acquisition_type !== "set") warns.push(`${r.sku_id}: platform/edition があるのに acquisition_type が game/set ではありません`);
      }
    }
    if (problems.length > 0 || warns.length > 0) {
      console.log("## catalog.csv の参照・ゲーム行ルール");
      problems.forEach((p) => console.log(`  ✗ ${p}`));
      warns.forEach((w) => console.log(`  ! ${w}`));
      errorCount += problems.length;
      warningCount += warns.length;
      console.log("");
    }
  }

  // ip_terms.csv: (ip, term_ja) の重複
  if (loaded["ip_terms.csv"]) {
    const seen = new Set();
    const dups = [];
    for (const r of loaded["ip_terms.csv"].records) {
      const k = `${r.ip} ${r.term_ja}`;
      if (seen.has(k)) dups.push(`${r.ip}/${r.term_ja}`);
      seen.add(k);
    }
    if (dups.length > 0) {
      console.log("## ip_terms.csv");
      dups.forEach((d) => console.log(`  ✗ (ip, term_ja) が重複しています: ${d}`));
      errorCount += dups.length;
      console.log("");
    }
  }

  // official=false（非公式品）は、カタログに意図的に収録したファンメイド等のブランドだけに使う（SPEC.md 2.2）。
  // 公式ライセンスを前提にした入手経路（くじ・国内コラボ・海外ライセンス・ゲーム・書籍など）と組み合わさっていたら、
  // official の付け間違いの可能性が高い（2026-10-08 にも U-TREASURE 20件で同じ誤記があった）。
  if (loaded["catalog.csv"]) {
    const LICENSED_ONLY = new Set(["kuji", "prize", "capsule", "blind", "jp_collab", "western_license", "game", "book", "music", "furoku", "bonus"]);
    const suspicious = loaded["catalog.csv"].records.filter(
      (r) => (r.official || "").trim().toLowerCase() === "false" && LICENSED_ONLY.has(r.acquisition_type)
    );
    if (suspicious.length > 0) {
      console.log("## catalog.csv の official");
      console.log(`  ! official=false なのに acquisition_type が公式ライセンス品のものです（official の付け間違いの可能性）: ${suspicious.map((r) => `${r.sku_id}(${r.acquisition_type})`).join(", ")}`);
      warningCount += suspicious.length;
      console.log("");
    }
  }

  // 作品マスタ（ips.csv）と作品ごとの設定（ip-config/）
  if (loaded["ips.csv"]) {
    const errs = checkIps(loaded["ips.csv"].records);
    for (const x of loadIps()) errs.push(...validateIpConfig(x, loadIpConfig(x.ip)));
    console.log("## ips.csv（作品マスタ）と ip-config/");
    if (errs.length === 0) console.log(`  ✓ ${loaded["ips.csv"].records.length} 作品、問題なし`);
    errs.forEach((e) => console.log(`  ✗ ${e}`));
    errorCount += errs.length;
    console.log("");
  }

  // 転送表（redirects.csv）
  if (loaded["redirects.csv"] && loaded["catalog.csv"]) {
    const itemUrls = new Set(loaded["catalog.csv"].records.filter((r) => r.ip === "kingdom-hearts").map((r) => `/kingdomhearts/item/${encodeURIComponent(r.sku_id)}`));
    const errs = checkRedirects(loaded["redirects.csv"].records, itemUrls);
    console.log("## redirects.csv の転送先");
    if (errs.length === 0) console.log(`  ✓ ${loaded["redirects.csv"].records.length} 行、問題なし`);
    errs.forEach((e) => console.log(`  ✗ ${e}`));
    errorCount += errs.length;
    console.log("");
  }

  // 値の分布（KAI-004 型）：作品名の登録漏れと表記ゆれ。catalog.csv と product_lines.csv の両方を見る。
  for (const filename of ["catalog.csv", "product_lines.csv"]) {
    if (!loaded[filename]) continue;
    const { records } = loaded[filename];
    const cols = DISTRIBUTION_COLUMNS.filter((c) => loaded[filename].header.includes(c));
    const issues = checkValueDistributions(records, cols);
    const noIp = filename === "product_lines.csv" ? records.filter((r) => !r.ip).map((r) => r.line_id) : [];
    if (issues.length > 0 || noIp.length > 0) {
      console.log(`## ${filename} の値の分布（作品名・表記ゆれ）`);
      issues.forEach((i) => console.log(formatDistributionIssue(i)));
      if (noIp.length > 0) console.log(`  ! ip が空欄のラインが ${noIp.length} 行あります（商品の ip との突き合わせができません）: ${noIp.join(", ")}`);
      errorCount += issues.filter((i) => i.type === "unknown_ip").length;
      warningCount += issues.filter((i) => i.type !== "unknown_ip").length + (noIp.length > 0 ? 1 : 0);
      console.log("");
    }
  }

  // typical_channels の値が channels.csv の channel_name にあるか（販路の表記ゆれを早めに見つけるため）。
  // Web版（discover.html）の別名対応表は表示側の応急処置なので、データ側のずれはここで知らせる。
  if (loaded["catalog.csv"] && loaded["channels.csv"]) {
    const known = new Set(loaded["channels.csv"].records.map((r) => r.channel_name));
    const unknown = new Map(); // 値 -> 使っている行数
    for (const r of loaded["catalog.csv"].records) {
      for (const v of (r.typical_channels || "").split("|").map((s) => s.trim()).filter(Boolean)) {
        if (!known.has(v)) unknown.set(v, (unknown.get(v) ?? 0) + 1);
      }
    }
    if (unknown.size > 0) {
      const uses = [...unknown.values()].reduce((a, b) => a + b, 0);
      console.log("## catalog.csv の typical_channels");
      console.log(`  ! channels.csv の channel_name に無い値が ${unknown.size} 種類（延べ ${uses} 件）あります。channels.csv に行を足すか、既存の channel_name に揃えてください:`);
      console.log(`    ${[...unknown].sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v}（${n}）`).join(", ")}`);
      warningCount += 1;
      console.log("");
    }
  }

  // source_url に複数のURLを書くときは「 ; 」（半角空白＋セミコロン＋半角空白）で区切る（SPEC.md 2章）。
  // 「 | 」など別の区切りや、URL以外の文（サイト名だけ等）だと、Web版のリンク・check-urls が正しく動かない。
  for (const filename of ["catalog.csv", "product_lines.csv"]) {
    if (!loaded[filename]) continue;
    const { header, records } = loaded[filename];
    const idKey = header[0];
    const bad = records.filter((r) =>
      (r.source_url || "").split(" ; ").some((u) => u.trim() && !/^https?:\/\/\S+$/.test(u.trim()))
    );
    if (bad.length > 0) {
      console.log(`## ${filename} の source_url`);
      console.log(`  ! 1つのURLとして読めない値が ${bad.length} 行あります（複数のURLは「 ; 」で区切ってください）: ${bad.map((r) => r[idKey]).join(", ")}`);
      warningCount += bad.length;
      console.log("");
    }
  }

  console.log("---");
  console.log(`エラー: ${errorCount} 件 / 警告: ${warningCount} 件`);
  if (errorCount === 0 && warningCount === 0) {
    console.log("問題は見つかりませんでした。");
  }
  // エラーがあれば終了コードを 1 にする（deploy.yml の「validate が落ちたら公開しない」を実際に効かせる。2026-11-08 まではいつも 0 だった）
  if (errorCount > 0) process.exitCode = 1;
}

// テストから関数だけを読み込めるよう、直接実行したときだけ動かす
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
