// 「作品のページには出さず、ブランドのページにだけ出す」印（data/listing_scope.csv の brand_only、2026-11-30）。
// 依頼：claude/PM依頼_ブランドだけに出す印とMCPの説明_2026-11-30.md。
// 試しの1件（sixon-kh-chocobird-charm。2026-12-07 に Sugoi の行を取り下げたので Six On の品に替えた）は、リポジトリのファイルには書かず、
// 一時フォルダの listing_scope.csv と、各ビルド関数の brandOnly 引数で入れる（ほかのテストと並んで動いても影響しないように）。
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
// @ts-expect-error -- JS のビルドスクリプト（型定義なし）
import { brandOnlySet, loadListingScope, withdrawnSet, LISTING_SCOPE_COLUMNS, LISTING_SCOPES } from "../scripts/lib/listing-scope.mjs";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { parseCsv } from "../scripts/lib/csv.mjs";
// @ts-expect-error -- JS のビルドスクリプト（型定義なし）
import { buildItemPages } from "../scripts/build-item-pages.mjs";
// @ts-expect-error -- JS のビルドスクリプト（型定義なし）
import { buildIpPages } from "../scripts/build-ip-pages.mjs";
// @ts-expect-error -- JS のビルドスクリプト（型定義なし）
import { buildShelves } from "../scripts/build-shelf.mjs";
import worker, { type Env } from "../src/worker.js";
import { discoverCatalog } from "../src/tools/discover.js";
import { brandOnlySkus, listingScope } from "../src/lib/listing-scope.js";
import { catalog } from "../src/lib/store.js";

const SKU = "sixon-kh-chocobird-charm";
const TRIAL = new Set([SKU]);
const NONE = new Set<string>();
const ITEM_PATH = `/kingdomhearts/item/${SKU}`;

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
function tempData(rows: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "mg-scope-"));
  dirs.push(dir);
  cpSync("data", join(dir, "data"), { recursive: true });
  writeFileSync(join(dir, "data", "listing_scope.csv"), ["sku_id,scope,reason,date", ...rows].join("\n") + "\n");
  return dir;
}

const env: Env = {
  KH_KV: { async get() { return null; }, async put() {} },
  RATE_LIMITER: { async limit() { return { success: true }; } },
};
async function callTool(name: string, args: unknown) {
  const res = await worker.fetch(
    new Request("https://example.com/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }),
    env
  );
  const body = (await res.json()) as { result: { content: { text: string }[] } };
  return JSON.parse(body.result.content[0].text);
}

describe("data/listing_scope.csv", () => {
  // 2026-11-30：作品名を示していない Sugoi の43件に brand_only を付けた。
  // 2026-12-07：Sugoi Collection からの取り下げ依頼で、Sugoi の115件すべてを withdrawn にした（brand_only の43件も含む）。
  const csvRows = parseCsv(readFileSync("data/catalog.csv", "utf8")) as string[][];
  const head = csvRows[0];
  const allCatalog = csvRows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])) as Record<string, string>);
  it("has the header, and every row is a known scope for a fan-made catalog.csv item", () => {
    expect(readFileSync("data/listing_scope.csv", "utf8").split("\n")[0].trim()).toBe(LISTING_SCOPE_COLUMNS.join(","));
    const rows = loadListingScope() as { sku_id: string; scope: string; reason: string }[];
    for (const r of rows) {
      expect(LISTING_SCOPES).toContain(r.scope);
      const s = allCatalog.find((x) => x.sku_id === r.sku_id);
      expect(s, r.sku_id).toBeDefined();
      expect(s!.official.trim().toLowerCase(), r.sku_id).toBe("false");
    }
    // listing_scope.json（MCP が読む）には withdrawn の行を入れない
    expect(listingScope.every((r) => r.scope === "brand_only")).toBe(true);
    expect(brandOnlySkus.size).toBe(rows.filter((r) => r.scope === "brand_only").length);
    expect(catalog.some((s) => s.sku_id === SKU)).toBe(true);
  });
  it("Sugoi Collection's 115 items are withdrawn: kept in catalog.csv, left out of the built catalog", () => {
    const w = withdrawnSet() as Set<string>;
    const sugoi = allCatalog.filter((s) => s.sku_id.startsWith("sugoi-kh-"));
    expect(sugoi).toHaveLength(115);
    for (const s of sugoi) expect(w.has(s.sku_id), s.sku_id).toBe(true);
    expect(catalog.some((s) => w.has(s.sku_id))).toBe(false);
    expect(catalog.some((s) => s.sku_id.startsWith("sugoi-"))).toBe(false);
  });
  it("brand_only rows are read from the file", () => {
    const dir = tempData([`${SKU},brand_only,no series named by the brand,2026-11-30`]);
    expect([...brandOnlySet(dir)]).toEqual([SKU]);
  });
});

describe("withdrawn items (Sugoi Collection, 2026-12-07) are nowhere on the site or in the MCP", () => {
  type Built = { pages: { sku: string; html: string }[]; collections: { kind: string; html: string }[]; brands: { kind: string; path: string; html: string }[]; sitemap: string };
  const built = buildItemPages({ write: false }) as Built;
  it("no item page, no brand page, nothing in the sitemap, collections or other brand pages", () => {
    expect(built.pages.some((p) => p.sku.startsWith("sugoi-"))).toBe(false);
    expect(built.brands.some((b) => b.path === "/brands/sugoi-collection")).toBe(false);
    expect(built.sitemap).not.toMatch(/sugoi/i);
    for (const c of built.collections) expect(c.html).not.toContain("/item/sugoi-");
    for (const b of built.brands) expect(b.html).not.toMatch(/Sugoi Collection|\/brands\/sugoi-collection/);
  });
  it("the series page and the first view leave them out", () => {
    const ip = buildIpPages({ write: false }) as { pages: { ip: string; html: string }[]; hub: string };
    for (const p of ip.pages) expect(p.html).not.toContain("/item/sugoi-");
    const shelves = buildShelves({ write: false }) as { items: { sku: string }[] }[];
    expect(shelves.flatMap((s) => s.items).some((i) => i.sku.startsWith("sugoi-"))).toBe(false);
  });
  it("discover, explain_product and resolve_listing do not return them", async () => {
    const d = discoverCatalog({ limit: 5000 }, catalog);
    expect(d.items.some((i: { sku_id: string }) => i.sku_id.startsWith("sugoi-"))).toBe(false);
    const e = await callTool("explain_product", { sku_id: "sugoi-kh-star-flower-ring" });
    expect(e.error).toMatch(/not found/i);
    const r = await callTool("resolve_listing", { title: "Sugoi Collection Kingdom Hearts Star Flower Ring" });
    expect(r.candidates.some((c: { sku_id: string }) => c.sku_id.startsWith("sugoi-"))).toBe(false);
  });
});

describe("validate checks listing_scope.csv", () => {
  const run = (rows: string[]) => {
    const dir = tempData(rows);
    return spawnSync(process.execPath, ["scripts/validate-data.mjs"], { env: { ...process.env, VALIDATE_DATA_DIR: join(dir, "data") }, encoding: "utf8" });
  };
  it("accepts a brand_only row for a catalog item", () => {
    const r = run([`${SKU},brand_only,no series named by the brand,2026-11-30`]);
    expect(r.stdout).toMatch(/エラー: 0 件/);
    expect(r.status).toBe(0);
  }, 60_000);
  it("rejects an unknown sku_id, an unknown scope and duplicates", () => {
    const r = run([`no-such-sku,brand_only,x,2026-11-30`, `${SKU},series_only,x,2026-11-30`, `${SKU},brand_only,x,2026-11-30`]);
    expect(r.stdout).toContain("catalog.csv に無い sku_id があります: no-such-sku");
    expect(r.stdout).toMatch(/scope.*series_only/);
    expect(r.stdout).toContain(`sku_id が重複しています: ${SKU}`);
    expect(r.status).toBe(1);
  }, 60_000);
});

describe(`a trial brand_only row (${SKU})`, () => {
  type Built = { pages: { sku: string; brandOnly: boolean; html: string }[]; collections: { kind: string; html: string }[]; brands: { kind: string; path: string; html: string }[]; sitemap: string };
  const before = buildItemPages({ write: false, brandOnly: NONE }) as Built;
  const after = buildItemPages({ write: false, brandOnly: TRIAL }) as Built;

  it("leaves the series pages, collections, browse and sitemap", () => {
    expect(before.sitemap).toContain(`https://merchgraph.app${ITEM_PATH}</loc>`);
    expect(after.sitemap).not.toContain(ITEM_PATH);
    expect(before.collections.some((c) => c.html.includes(ITEM_PATH))).toBe(true);
    expect(after.collections.some((c) => c.html.includes(ITEM_PATH))).toBe(false);
    // ほかの品の商品ページの「同じライン・同じキャラ」のつながりにも出ない（ブランドの「More from」には出る）
    const others = after.pages.filter((p) => p.sku !== SKU && p.html.includes(ITEM_PATH));
    for (const p of others) expect(p.html.match(/<section class="related brand-more">[\s\S]*?<\/section>/)?.[0]).toContain(ITEM_PATH);
  });

  it("keeps its item page at the same URL, without naming the series", () => {
    const p = after.pages.find((x) => x.sku === SKU)!;
    expect(p.brandOnly).toBe(true);
    expect(p.html).toContain(`<link rel="canonical" href="https://merchgraph.app${ITEM_PATH}" />`);
    expect(p.html).toContain('<div class="crumbs"><a href="/">Merchgraph</a> › <a href="/brands">Fan-made brands</a> › <a href="/brands/six-on-clothing">Six On Clothing</a></div>');
    expect(p.html).toContain("unofficial, fan-made merchandise by Six On Clothing");
    expect(p.html).not.toContain("unofficial, fan-made Kingdom Hearts merchandise");
    expect(p.html).toMatch(/<title>[^<]*\| Merchgraph \| Six On Clothing<\/title>/);
    expect(p.html).toContain("<h2>More from Six On Clothing</h2>");
    // 「See it in the catalog」（作品のカタログ）の代わりに、ブランドのページへのリンク（2026-11-30〜）
    expect(p.html).not.toContain("/kingdomhearts/#item=");
    expect(p.html).not.toContain("See it in the catalog");
    expect(p.html).toContain('<a class="cta" href="/brands/six-on-clothing">See all items from Six On Clothing ›</a>');
    // 印の無い品は今までどおり
    const plain = before.pages.find((x) => x.sku === SKU)!;
    expect(plain.brandOnly).toBe(false);
    expect(plain.html).toContain("unofficial, fan-made Kingdom Hearts merchandise");
    expect(plain.html).toContain(`<a class="cta" href="/kingdomhearts/#item=${SKU}">See it in the catalog (search links, share, report a mistake) ›</a>`);
    expect(plain.html).not.toContain("See all items from");
  });

  it("is listed on the brand page under Other items, not under the series", () => {
    const brand = after.brands.find((b) => b.path === "/brands/six-on-clothing")!.html;
    const other = brand.match(/<h2>Other items \(1\)<\/h2>[\s\S]*?<\/section>/)?.[0];
    expect(other).toContain(`href="${ITEM_PATH}"`);
    const kh = brand.match(/<h2>Kingdom Hearts \(\d+\)<\/h2>[\s\S]*?<\/section>/)![0];
    expect(kh).not.toContain(`href="${ITEM_PATH}"`);
    expect(before.brands.find((b) => b.path === "/brands/six-on-clothing")!.html).not.toContain("Other items");
  });

  it("leaves the series page's item count and no-JS list, the hub count and the first view", () => {
    type Ip = { pages: { ip: string; file: string; html: string }[]; hub: string };
    const b = buildIpPages({ write: false, brandOnly: NONE }) as Ip;
    const a = buildIpPages({ write: false, brandOnly: TRIAL }) as Ip;
    const count = (r: Ip) => Number(r.pages.find((p) => p.ip === "kingdom-hearts" && p.file.endsWith("index.html"))!.html.match(/<h2>([\d,]+) Kingdom Hearts items<\/h2>/)![1].replace(/,/g, ""));
    expect(count(a)).toBe(count(b) - 1);
    const shelves = buildShelves({ write: false, brandOnly: TRIAL }) as { items: { sku: string }[] }[];
    expect(shelves.flatMap((s) => s.items).some((i) => i.sku === SKU)).toBe(false);
  });

  it("leaves discover (with or without ip), but explain_product and resolve_listing still find it", async () => {
    const all = { limit: 5000 };
    const ids = (r: { items: { sku_id: string }[] }) => r.items.map((i) => i.sku_id);
    expect(ids(discoverCatalog({ ip: "kingdom-hearts", ...all }, catalog, { brandOnly: NONE }))).toContain(SKU);
    expect(ids(discoverCatalog({ ip: "kingdom-hearts", ...all }, catalog, { brandOnly: TRIAL }))).not.toContain(SKU);
    expect(ids(discoverCatalog({ ...all }, catalog, { brandOnly: TRIAL }))).not.toContain(SKU);
    const e = await callTool("explain_product", { sku_id: SKU });
    expect(e.sku_id).toBe(SKU);
    expect(e.page_url).toBe(`https://merchgraph.app${ITEM_PATH}`);
    const r = await callTool("resolve_listing", { title: e.name_en });
    expect(r.candidates.map((c: { sku_id: string }) => c.sku_id)).toContain(SKU);
  });
});
