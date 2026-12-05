// KH 25周年展のグッズのまとめページ（2026-12-03、claude/PM依頼_KH展グッズの英語ページ_2026-12-03.md）
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { eventItems, loadEvents, whereToBuy, eventLinks } from "../scripts/lib/events.mjs";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { renderEventPage, buildItemPages, MCP_URL } from "../scripts/build-item-pages.mjs";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { buildIpPages } from "../scripts/build-ip-pages.mjs";
import { CLICK_KINDS } from "../web-worker/clicks.js";

const [ev] = loadEvents("kingdom-hearts", process.cwd());
const series = { ip: "kingdom-hearts", path: "/kingdomhearts/", name: "Kingdom Hearts", rights: "Disney and Square Enix", packageCredit: "x", coverage: "full" };
const row = (o: Record<string, string>) => ({ ip: "kingdom-hearts", sku_id: "x", line_id: "x", name_ja: "", name_en: "", msrp_jpy: "", price_basis: "msrp", acquisition_type: "event", availability_hint: "event_only", typical_channels: "", notes: "", source_url: "https://www.sonymusicsolutions.co.jp/kh25th-exhibition/goods/", currency: "JPY", ...o });
const rows = [
  row({ sku_id: "kh-25th-exhibition-acrylic-sora", line_id: "kh-25th-exhibition-goods-2", name_ja: "アクリルスタンド ソラ", name_en: "Acrylic Stand Sora", msrp_jpy: "1650", notes: "会場と事前通販で販売。" }),
  row({ sku_id: "kh-25th-exhibition-tshirt", line_id: "kh-25th-exhibition-goods-2", name_ja: "Tシャツ", name_en: "T-shirt", msrp_jpy: "4950", notes: "会場限定。" }),
  row({ sku_id: "kh-25th-exhibition-bonus-sticker", line_id: "kh-25th-exhibition-bonus", name_ja: "入場特典 ランダムステッカー", name_en: "Admission bonus random sticker", acquisition_type: "novelty", price_basis: "none" }),
  row({ sku_id: "kh-25th-exhibition-ticket-set", line_id: "other-line", name_ja: "グッズ付き入場券 セット", name_en: "Ticket with goods", msrp_jpy: "8800", source_url: "https://example.com/" }),
  row({ sku_id: "kh-other", line_id: "kh-other", name_ja: "関係ない品", source_url: "https://example.com/" }),
  { ...row({ sku_id: "op-thing", line_id: "kh-25th-exhibition-x" }), ip: "one-piece" },
];

describe("which catalog rows are exhibition goods", () => {
  it("picks rows by line_id prefix, official source URL or name; only for the event's series", () => {
    expect(eventItems(ev, rows).map((s: { sku_id: string }) => s.sku_id)).toEqual(["kh-25th-exhibition-acrylic-sora", "kh-25th-exhibition-tshirt", "kh-25th-exhibition-bonus-sticker"]);
    const byName = eventItems(ev, [row({ sku_id: "n", line_id: "z", name_ja: "KINGDOM HEARTS 25th ANNIVERSARY EXHIBITION グッズ付き入場券", source_url: "" })]);
    expect(byName).toHaveLength(1);
    expect(eventItems({ ...ev, match: { ...ev.match, exclude: ["kh-25th-exhibition-tshirt"] } }, rows)).toHaveLength(2);
  });
  it("finds nothing by mistake in today's catalog (no other anniversary/exhibition item is swept in)", () => {
    const catalog = JSON.parse(readFileSync("src/data/catalog.json", "utf8"));
    for (const s of eventItems(ev, catalog)) expect(`${s.line_id} ${s.source_url} ${s.name_ja} ${s.name_en}`).toMatch(/exhibition|25周年記念展/i);
  });
});

describe("where to buy", () => {
  it("tells venue + online, venue only, ticket bundle and admission bonus apart", () => {
    expect(rows.slice(0, 4).map((s) => whereToBuy(s).key)).toEqual(["online", "venue", "bonus", "ticket"]);
    expect(whereToBuy(row({ notes: "会場限定。通販なし。" })).key).toBe("venue");
    expect(whereToBuy(row({ acquisition_type: "retail", availability_hint: "unknown" })).key).toBe("unknown");
  });
  it("reads 'no online sale' in its other spellings (通販無し・ナシ・ありません・予定はない) as venue only, and 事前通販あり as online", () => {
    for (const n of ["会場限定。通販無し。", "通販ナシ", "通販はありません。", "通販の予定はない。", "オンライン販売は行いません。", "通販は無い"]) expect(whereToBuy(row({ notes: n })).key, n).toBe("venue");
    expect(whereToBuy(row({ notes: "会場と事前通販あり。" })).key).toBe("online");
  });
  it("a paid goods-included ticket's extra (acquisition_type=bonus) is a ticket bundle, not a free admission bonus", () => {
    expect(whereToBuy(row({ acquisition_type: "bonus", name_ja: "KH展 グッズ付き入場券特典 キャラクターミニカード", notes: "「グッズ付き入場券」の特典。単品販売は無い。" })).key).toBe("ticket");
    expect(whereToBuy(row({ acquisition_type: "bonus", name_ja: "来場者特典 ステッカー", notes: "来場者全員に無料配布" })).key).toBe("bonus");
    const catalog = JSON.parse(readFileSync("src/data/catalog.json", "utf8"));
    for (const id of ["kh-25th-exhibition-ticket-bonus-card", "kh-25th-exhibition-ticket-bonus-minicards", "kh-25th-exhibition-ticket-bonus-folder"]) {
      const s = catalog.find((x: { sku_id: string }) => x.sku_id === id);
      if (s) expect(whereToBuy(s).key, id).toBe("ticket");
    }
  });
});

describe("the page", () => {
  const html = renderEventPage(ev, series, eventItems(ev, rows), { "kh-25th-exhibition-acrylic-sora": "https://www.sonymusicsolutions.co.jp/img/a.jpg" }, { USD: 158.5, EUR: 176.9, GBP: 209.4 });
  it("shows names in English and Japanese, yen and approximate foreign prices, where to buy, and links", () => {
    expect(html).toContain("Acrylic Stand Sora");
    expect(html).toContain("アクリルスタンド ソラ");
    expect(html).toContain("¥1,650");
    expect(html).toMatch(/about \$10\.41 · €9\.33/);
    expect(html).toContain("Venue + online");
    expect(html).toContain("Venue only");
    expect(html).toContain("Not for sale");
    expect(html).toContain('href="/kingdomhearts/item/kh-25th-exhibition-acrylic-sora"');
    expect(html).toContain("Official info ↗");
  });
  it("shows the photo uncropped with its credit, the dates, the unofficial note and the MCP example", () => {
    expect(html).toContain("object-fit: contain");
    expect(html).not.toMatch(/object-fit:\s*cover/);
    expect(html).toContain("Image: <a");
    expect(html).toContain("5 Feb 2027 – 4 Apr 2027");
    expect(html).toContain("Unofficial summary.");
    expect(html).toContain("no connection to the exhibition or its organisers, or to the rights holders (");
    expect(html).toContain(MCP_URL);
    expect(html).toContain("Paste this Mercari listing title");
    expect(html).not.toMatch(/<img[^>]*logo/i);
  });
  it("marks outbound links with click kinds the site already counts", () => {
    const kinds = [...html.matchAll(/data-out="([a-z]+)"/g)].map((m) => m[1]);
    expect(kinds).toContain("shop");
    expect(kinds).toContain("source");
    for (const k of kinds) expect(CLICK_KINDS).toContain(k);
    expect(html).toContain("navigator.sendBeacon('/api/click'");
  });
  it("says the list is being added when no goods are in the catalog yet", () => {
    expect(renderEventPage(ev, series, [], {}, {})).toContain("we are adding the items now");
  });
});

describe("sharing on social media (2026-12-05)", () => {
  it("the exhibition page has a large share image made by the site, with its own title and description", () => {
    const html = renderEventPage(ev, series, [], {}, {});
    expect(html).toContain('<meta property="og:image" content="https://merchgraph.app/og/kh-exhibition-2027.png" />');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(html).toContain('<meta property="og:image:width" content="1200" />');
    expect(html).toMatch(/<meta property="og:title" content="KH 25th Anniversary Exhibition goods: every item, price and where to buy" \/>/);
    // 画像は web/og/ に置いたサイト自前のもの（1200×630 の PNG）
    const png = readFileSync("web/og/kh-exhibition-2027.png");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });
});

describe("top page order (2026-12-05)", () => {
  it("puts the exhibition card above 'Pick a series', not inside the series list", () => {
    const hub = buildIpPages({ write: false }).hub as string;
    const card = hub.indexOf('<section class="ev-banner"');
    expect(card).toBeGreaterThan(0);
    expect(card).toBeLessThan(hub.indexOf('id="seriesTitle"'));
    expect(hub.indexOf('class="event-cards"')).toBeLessThan(hub.indexOf('<section class="section" id="series"'));
  });
});

describe("build", () => {
  it("writes /kingdomhearts/exhibition-2027 and puts it in the sitemap", () => {
    const r = buildItemPages({ write: false });
    expect(r.collections.find((c: { kind: string }) => c.kind === "event")?.path).toBe("/kingdomhearts/exhibition-2027");
    expect(r.sitemap).toContain("https://merchgraph.app/kingdomhearts/exhibition-2027");
  });
  it("links to it once from the KH page and once from the top page", () => {
    const r = buildIpPages({ write: false });
    const kh = r.pages.find((p: { ip: string; file: string }) => p.ip === "kingdom-hearts" && p.file.endsWith("index.html")).html;
    // 2026-12-04〜：1行の文字ではなく「お知らせのカード」。リンクには流入の印（?ref=）を付ける
    expect(kh.match(/href="\/kingdomhearts\/exhibition-2027\?ref=kingdomhearts-banner"/g)).toHaveLength(1);
    expect(r.hub.match(/href="\/kingdomhearts\/exhibition-2027\?ref=home-banner"/g)).toHaveLength(1);
    expect(kh).toContain('class="ev-banner compact"');
    expect(r.hub).toContain('<h2 class="evb-title">KH 25th Anniversary Exhibition — Tokyo, Feb 5 – Apr 4, 2027</h2>');
    expect(r.hub).toContain("Venue-only goods, ticket holders only. Every announced item with its release price, in English.");
    expect(r.hub).toContain("See the exhibition goods →");
    // 写真は切り抜かない（contain）、出典を表示
    expect(r.hub).toMatch(/\.evb-pics img \{[^}]*object-fit: contain/);
    expect(r.hub).toMatch(/class="evb-credit">Photos: <a /);
    const op = r.pages.find((p: { ip: string; file: string }) => p.ip === "one-piece" && p.file.endsWith("index.html")).html;
    expect(op).not.toContain("exhibition-2027");
    expect(eventLinks([ev], "2027-06-01")).toHaveLength(0);
  });
});
