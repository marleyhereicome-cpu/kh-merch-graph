// 掲載の範囲（data/listing_scope.csv、2026-11-30〜。ファンメイド掲載ルール §2-2 の運用）。
//   列：sku_id, scope, reason, date。scope の値は brand_only だけ。ファイルに無い品は今までどおり。
//   brand_only：ブランドが作品やキャラクターを示していない品。作品のページ・作品のまとめのページ・サイトマップ・
//   ファーストビューや季節の棚・作品での絞り込み（MCP の discover）には出さず、ブランドのページ（/brands/<名前>）の
//   「Other items」にだけ出す。商品ページの URL・explain_product・resolve_listing での個別の照会はそのまま。
// MCP 側は src/lib/listing-scope.ts（build:data が作る src/data/listing_scope.json を読む）。
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCsv } from "./csv.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
// withdrawn（2026-12-07〜）：権利者・ブランドからの取り下げ依頼で掲載を外した品。行は catalog.csv に残すが、
//   build:data が src/data/*.json から除くので、Web版（作品・商品・ブランド・まとめのページ、sitemap、検索）と
//   MCP（discover・explain_product・resolve_listing）のどこにも出ない。再掲載するときはこのファイルの行を消す。
export const LISTING_SCOPES = ["brand_only", "withdrawn"];
export const LISTING_SCOPE_COLUMNS = ["sku_id", "scope", "reason", "date"];

export function loadListingScope(root = ROOT) {
  return loadCsv(join(root, "data"), "listing_scope.csv").records;
}

/** brand_only の sku_id の集合 */
export function brandOnlySet(root = ROOT) {
  return new Set(loadListingScope(root).filter((r) => r.scope === "brand_only").map((r) => r.sku_id));
}

/** 取り下げ（withdrawn）の sku_id の集合 */
export function withdrawnSet(root = ROOT) {
  return new Set(loadListingScope(root).filter((r) => r.scope === "withdrawn").map((r) => r.sku_id));
}

/** 作品のページなどに出す行（brand_only を除く） */
export const seriesVisible = (rows, brandOnly) => rows.filter((r) => !brandOnly.has(r.sku_id));
