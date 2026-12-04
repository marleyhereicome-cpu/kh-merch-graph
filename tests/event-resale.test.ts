// KH 展ページの転売の確かめ方（2026-12-03、claude/PM依頼_KH展ページに転売の確かめ方_2026-12-03.md）
import { describe, expect, it } from "vitest";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { renderEventPage, resaleQuery, mercariSearchUrl, outboundClickScript } from "../scripts/build-item-pages.mjs";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { loadEvents } from "../scripts/lib/events.mjs";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { summarizeRefClicks } from "../scripts/weekly-metrics.mjs";
import { recordClick } from "../web-worker/clicks.js";

const [ev] = loadEvents("kingdom-hearts", process.cwd());
const series = { ip: "kingdom-hearts", path: "/kingdomhearts/", name: "Kingdom Hearts", rights: "Square Enix, Disney", packageCredit: "x", coverage: "full" };
const row = (o: Record<string, string>): Record<string, string> => ({ ip: "kingdom-hearts", price_basis: "msrp", acquisition_type: "event", availability_hint: "event_only", currency: "JPY", notes: "会場の公式ショップのみ、通販なし。", source_url: "https://www.sonymusicsolutions.co.jp/kh25th-exhibition", ...o });
const badge = row({ sku_id: "kh-25th-exhibition-canbadge-random", name_ja: "「KINGDOM HEARTS 25th ANNIVERSARY EXHIBITION」 ランダムキービジュアル缶バッジ(全12種)", name_en: "Random Key Visual Can Badge", msrp_jpy: "600" });
const ticket = row({ sku_id: "kh-25th-exhibition-ticket-bonus-card", acquisition_type: "bonus", name_ja: "KINGDOM HEARTS 25th ANNIVERSARY EXHIBITION グッズ付き入場券特典 キービジュアルチケット風カード（野村哲也ディレクター複製サイン入り）", name_en: "Goods-Included Ticket Bonus: Card" });
const bonus = row({ sku_id: "kh-25th-exhibition-admission-bonus-sticker-wave1", acquisition_type: "bonus", name_ja: "来場者特典 第1弾 ランダムキービジュアルステッカー(全12種)", name_en: "Visitor Bonus Sticker" });
const html = renderEventPage(ev, series, [badge, ticket, bonus], {}, { USD: 158.5, EUR: 176.9, GBP: 209.4 });

describe("resale search", () => {
  it("searches Mercari with the item's exact Japanese name (2026-12-04)", () => {
    expect(resaleQuery(badge)).toBe(badge.name_ja);
    expect(resaleQuery(ticket)).toBe(ticket.name_ja);
    expect(mercariSearchUrl(badge)).toBe(`https://jp.mercari.com/search?keyword=${encodeURIComponent(badge.name_ja)}`);
  });
  it("says resale listings usually appear after opening day", () => {
    expect(html).toContain("Resale listings usually appear after the exhibition opens on Feb 5, 2027; until then the search may show nothing.");
  });
});

describe("cards", () => {
  it("every card has 'Check resale prices' (market) and 'How to buy from abroad' (proxy) links", () => {
    const cards = html.split('<li class="card"').slice(1);
    expect(cards).toHaveLength(3);
    for (const c of cards) {
      expect(c).toMatch(/href="https:\/\/jp\.mercari\.com\/search\?keyword=[^"]+"[^>]*data-out="market">Check resale prices ↗/);
      expect(c).toContain('<a href="#from-abroad" data-out="proxy">How to buy from abroad ›</a>');
    }
    expect(html).toContain('id="from-abroad"');
    expect(html).toMatch(/href="https:\/\/buyee\.jp\/"[^>]*data-out="proxy"/);
  });
  it("shows the baseline line under a release price, and not for bonuses; a ticket extra says it comes with the ticket", () => {
    const [b, t, n] = html.split('<li class="card"').slice(1);
    expect(b).toContain("Release price — use it as the baseline when resale listings appear");
    expect(t).toContain("Comes with the goods-included ticket");
    expect(n).not.toContain("baseline");
    expect(n).toContain("Not for sale");
  });
  it("says goods are sold only inside the venue, and the disclaimer reads naturally", () => {
    expect(html).toContain("Goods are sold only inside the venue to ticket holders (one checkout per entry, item limits); no online sale has been announced.");
    expect(html).toContain("no connection to the exhibition or its organisers, or to the rights holders (Square Enix, Disney).");
  });
});

describe("clicks keep the ref mark", () => {
  it("the page script sends the ?ref= mark (kept for the tab) with each click", () => {
    const js = outboundClickScript("kingdom-hearts");
    expect(js).toContain("sessionStorage.setItem('mg_ref', ref)");
    expect(js).toContain("if (ref) body.r = ref;");
  });
  it("the site adds a per-ref click count, and still stores the plain click", async () => {
    const store = new Map<string, string>();
    const env = { MG_KV: { async get(k: string) { return store.get(k) ?? null; }, async put(k: string, v: string) { store.set(k, v); }, async list() { return { keys: [], list_complete: true }; } } };
    const req = (r?: string) => new Request("https://merchgraph.app/api/click", { method: "POST", body: JSON.stringify({ k: "market", d: "jp.mercari.com", ip: "kingdom-hearts", ...(r ? { r } : {}) }) });
    expect((await recordClick(req("X-1206a"), env as never, ["kingdom-hearts"], false)).status).toBe(204);
    await recordClick(req(), env as never, ["kingdom-hearts"], false);
    await recordClick(req("bad ref!"), env as never, ["kingdom-hearts"], false);
    const keys = [...store.keys()];
    expect(keys.filter((k) => k.startsWith("click:"))).toHaveLength(3);
    const rc = keys.filter((k) => k.startsWith("refclick:"));
    expect(rc).toHaveLength(1);
    expect(rc[0]).toMatch(/^refclick:\d{4}-\d{2}-\d{2}T\d{2}:x-1206a:market$/);
    expect(summarizeRefClicks([{ name: rc[0], count: Number(store.get(rc[0])) }], 0)).toEqual({ total: 1, by_ref_kind: { "x-1206a → フリマ検索": 1 } });
  });
});
