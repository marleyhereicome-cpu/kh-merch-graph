// 掲載の範囲（data/listing_scope.csv、2026-11-30〜。ファンメイド掲載ルール §2-2）。
// brand_only の品は、作品での絞り込み（discover）には出さない。explain_product・resolve_listing の個別の照会には今までどおり出す。
// 説明は scripts/lib/listing-scope.mjs の先頭。
import listingScopeJson from "../data/listing_scope.json" with { type: "json" };

export interface ListingScope {
  sku_id: string;
  scope: string;
  reason: string;
  date: string;
}

export const listingScope = listingScopeJson as unknown as ListingScope[];
export const brandOnlySkus: ReadonlySet<string> = new Set(listingScope.filter((r) => r.scope === "brand_only").map((r) => r.sku_id));
