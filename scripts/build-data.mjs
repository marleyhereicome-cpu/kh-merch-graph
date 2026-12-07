// data/*.csv を読み、サーバーが同梱する src/data/*.json に変換する。
// 実行: npm run build:data
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCsv } from "./lib/csv.mjs";
import { loadFxRates, deriveMsrpJpy } from "./lib/fx.mjs";
import { withdrawnSet } from "./lib/listing-scope.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, "..", "data");
const OUT_DIR = join(__dirname, "..", "src", "data");

const FILES = [
  "product_lines.csv",
  "catalog.csv",
  "condition_lexicon.csv",
  "bootleg_patterns.csv",
  "events.csv",
  "proxy_rates.csv",
  "other_ip_keywords.csv",
  "channels.csv",
  "out_of_scope_keywords.csv",
  "ip_terms.csv",
  "fx_rates.csv",
  // 消えた・変わった URL の転送表（2026-11-10）。Web版の Worker（web-worker/index.ts）が 301 で返す。
  "redirects.csv",
  // 作品マスタ（2026-11-11）。MCP のツール説明・llms.txt の対応作品一覧と、Web版の Worker の URL が読む。
  "ips.csv",
  // 掲載の範囲（2026-11-30〜）。brand_only の品は作品での絞り込み（discover）から外す（scripts/lib/listing-scope.mjs）。
  "listing_scope.csv",
];

function main() {
  mkdirSync(OUT_DIR, { recursive: true });

  const rates = loadFxRates(DATA_DIR);
  const fxProblems = [];

  // 取り下げ（data/listing_scope.csv の scope=withdrawn、2026-12-07〜）の品と、その品だけのラインは JSON に入れない。
  // Web版・MCP は src/data/*.json だけを読むので、ここで除けばどこにも出ない（行は catalog.csv に残る）。
  const withdrawn = withdrawnSet(join(__dirname, ".."));
  const catalogAll = loadCsv(DATA_DIR, "catalog.csv").records;
  const keptLines = new Set(catalogAll.filter((r) => !withdrawn.has(r.sku_id)).map((r) => r.line_id));
  const withdrawnLines = new Set(catalogAll.filter((r) => withdrawn.has(r.sku_id)).map((r) => r.line_id).filter((l) => !keptLines.has(l)));

  for (const filename of FILES) {
    let { records } = loadCsv(DATA_DIR, filename);
    if (filename === "catalog.csv") records = records.filter((r) => !withdrawn.has(r.sku_id));
    if (filename === "product_lines.csv") records = records.filter((r) => !withdrawnLines.has(r.line_id));
    if (filename === "listing_scope.csv") records = records.filter((r) => r.scope !== "withdrawn");
    // 外貨行の msrp_jpy は、CSV に書かれた値ではなく price_local × data/fx_rates.csv から必ず計算し直す。
    // レートを更新すれば本番の円換算もそろって更新され、$39.99 が ¥39.99 として扱われることも無い。
    if (filename === "catalog.csv") {
      for (const r of records) {
        const { msrp_jpy, problem } = deriveMsrpJpy(r, rates);
        r.msrp_jpy = msrp_jpy;
        if (problem) fxProblems.push(`${r.sku_id}: ${problem}`);
      }
    }
    const outName = filename.replace(/\.csv$/, ".json");
    const outPath = join(OUT_DIR, outName);
    writeFileSync(outPath, JSON.stringify(records, null, 2) + "\n", "utf8");
    console.log(`✓ ${filename} (${records.length}行) → src/data/${outName}`);
  }

  if (withdrawn.size > 0) console.log(`✓ 取り下げ（withdrawn）の ${withdrawn.size} 品・${withdrawnLines.size} ラインを JSON から除いた`);

  if (fxProblems.length > 0) {
    // 円換算できない行は msrp_jpy を空欄にして続行する（誤った円額を出すよりまし）。テストがこれを失敗として検出する。
    console.log(`! 円換算できなかった外貨行 ${fxProblems.length} 件（msrp_jpy を空欄にしました）:`);
    fxProblems.forEach((p) => console.log(`  - ${p}`));
  }
}

main();
