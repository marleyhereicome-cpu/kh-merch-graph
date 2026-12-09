// 作品ページ・作品一覧・llms.txt をビルド時に作る（2026-11-11、段階1「作品追加を設定だけにする」）。
//
// 入力:
//   data/ips.csv              作品マスタ（1作品1行。status=live の作品だけページを作る）
//   templates/ip/index.html   作品のカタログページの共通の本体
//   templates/ip/check.html   出品チェックの共通の本体
//   ip-config/<ip>/           作品固有の設定（任意。strings.json・季節企画・BGM・対訳表・透かし など）
//   templates/llms.txt        サイトの llms.txt の本体
// 出力（どれも生成物。リポジトリには入れない）:
//   web/<path>/index.html・web/<path>/check.html   作品ページ
//   web/ips.json                                     ハブ（web/index.html）が読む作品一覧
//   web/llms.txt                                     サイトの概要（作品の一覧は ips.csv から）
//   web/index.html・web/404.html                     ハブ（トップ）と 404 ページ（templates/hub.html・templates/404.html から。2026-11-12〜）
//
// 作品ページの見た目・動きを変えるときは templates/ip/ を直す（web/kingdomhearts/index.html は生成物）。
import { brandOnlySet, seriesVisible } from "./lib/listing-scope.mjs";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadCsv } from "./lib/csv.mjs";
import { fileURLToPath } from "node:url";
import { ROOT, joinList, loadIpConfig, loadIps, publicIps } from "./lib/ips.mjs";
import { ORIGIN, renderIpPage, validateIpConfig } from "./lib/ip-pages.mjs";
import { eventItems, eventLinks, eventPath, loadEvents } from "./lib/events.mjs";
import { imageCredit } from "./build-item-pages.mjs";
import { loadCatalogRows, seriesLinksHtml, staticItemsHtml, staticMetaText, staticSeriesHtml } from "./lib/static-content.mjs";

// 催しのグッズのまとめページ（ip-config/<ip>/events.json）への「お知らせのカード」（2026-12-04〜。前は1行の文字だった）。
// トップは作品一覧の上に横いっぱいの1枚、作品ページは検索欄の下に小さい版。link_until を過ぎたら出さない。
// 写真は events.json の banner_skus（展覧会のグッズ。公式ロゴ・キービジュアルそのものは選ばない）を images.json から1〜3枚。切り抜かず、出典を表示。
// リンクには ?ref=（home-banner／<作品>-banner）を付け、流入の印として数える（web-worker/refs.ts）。
const escHtml = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmtDay = (d, year) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
export const eventDates = (e) => (e.start.slice(0, 4) === e.end.slice(0, 4) ? `${fmtDay(e.start)} – ${fmtDay(e.end, true)}` : `${fmtDay(e.start, true)} – ${fmtDay(e.end, true)}`);
export const EVENT_BANNER_CSS = `<style>
  .ev-banner { position: relative; display: grid; grid-template-columns: minmax(0, 300px) minmax(0, 1fr); gap: 0; background: #FFFFFF; border: 1px solid var(--line); border-radius: 16px; overflow: hidden; margin: 0 0 18px; color: var(--ink); }
  .ev-banner::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 6px; background: var(--gold); }
  .evb-pics { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 1px; background: var(--line); padding-top: 6px; min-height: 150px; }
  .evb-pics figure { margin: 0; background: #FFFFFF; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .evb-pics img { max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; padding: 8px; display: block; }
  .evb-body { padding: 22px 22px 18px; display: flex; flex-direction: column; gap: 8px; }
  .evb-kicker { font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--navy); margin: 0; }
  .evb-title { font-family: 'Shippori Mincho', Georgia, serif; font-size: 23px; font-weight: 700; line-height: 1.3; margin: 0; }
  .evb-desc { font-size: 14px; line-height: 1.65; color: var(--ink-soft); margin: 0; }
  .evb-btn { align-self: flex-start; display: inline-block; margin-top: 4px; background: var(--navy); color: #FFFFFF; font-size: 14px; font-weight: 700; text-decoration: none; border-radius: 999px; padding: 9px 18px; }
  .evb-btn:hover, .evb-btn:focus-visible { background: var(--ink); color: #FFFFFF; }
  .evb-credit { font-size: 10.5px; color: var(--muted); margin: 2px 0 0; line-height: 1.5; }
  .evb-credit a { color: inherit; }
  .ev-banner.compact { grid-template-columns: minmax(0, 150px) minmax(0, 1fr); margin: 16px 0 0; border-radius: 14px; }
  .ev-banner.compact .evb-pics { min-height: 96px; }
  .ev-banner.compact .evb-body { padding: 14px 16px 12px; gap: 5px; }
  .ev-banner.compact .evb-title { font-size: 17px; }
  .ev-banner.compact .evb-desc { font-size: 13px; }
  .ev-banner.compact .evb-btn { font-size: 13px; padding: 7px 14px; }
  @media (max-width: 720px) {
    .ev-banner, .ev-banner.compact { grid-template-columns: 1fr; }
    .evb-pics { height: 120px; min-height: 0; }
    .ev-banner.compact .evb-pics { height: 88px; min-height: 0; }
    .evb-body { padding: 16px 16px 14px; }
    .evb-title { font-size: 20px; }
  }
</style>
`;
function readImages(x, root) {
  if (!x.images) return {};
  const f = join(root, "web", x.images.replace(/^\//, ""));
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
}
export function eventBannerHtml(x, e, { root = ROOT, catalogRows = [], compact = false, ref = "home-banner" } = {}) {
  const images = readImages(x, root);
  const bySku = new Map(eventItems(e, catalogRows).map((s) => [s.sku_id, s]));
  const pics = (e.banner_skus ?? [])
    .filter((sku) => bySku.has(sku) && /^https?:\/\//.test(images[sku] || ""))
    .slice(0, compact ? 2 : 3)
    .map((sku) => ({ sku, url: images[sku], name: bySku.get(sku).name_en || bySku.get(sku).name_ja, credit: imageCredit(images[sku], String(bySku.get(sku).source_url || "").split(/\s*\|\s*/)[0]) }));
  const credits = [...new Map(pics.filter((p) => p.credit).map((p) => [p.credit.name, p.credit])).values()];
  const href = `${eventPath(x, e)}?ref=${encodeURIComponent(ref)}`;
  const title = `${e.short_en} — ${e.city_en}, ${eventDates(e)}`;
  return `    <section class="ev-banner${compact ? " compact" : ""}" aria-label="${escHtml(e.short_en)}">
      ${pics.length ? `<div class="evb-pics">${pics.map((p) => `<figure><img src="${escHtml(p.url)}" alt="${escHtml(p.name)}" loading="lazy" referrerpolicy="no-referrer"></figure>`).join("")}</div>` : ""}
      <div class="evb-body">
        <p class="evb-kicker">Exhibition goods</p>
        <h2 class="evb-title">${escHtml(title)}</h2>
        <p class="evb-desc">${escHtml(e.banner_en || "")}</p>
        <a class="evb-btn" href="${escHtml(href)}">See the exhibition goods →</a>
        ${credits.length ? `<p class="evb-credit">Photos: ${credits.map((c) => `<a href="${escHtml(c.href)}" rel="noopener nofollow">${escHtml(c.name)}</a>`).join(" · ")}</p>` : ""}
      </div>
    </section>
`;
}
const bannersFor = (x, root, catalogRows, opts) => {
  const evs = eventLinks(loadEvents(x.ip, root));
  return evs.length ? EVENT_BANNER_CSS + evs.map((e) => eventBannerHtml(x, e, { root, catalogRows, ...opts })).join("") : "";
};

// 入手先の表示名（data/channels.csv の label_en、2026-12-09〜）。作品ページの JavaScript に書き込む。
// 「</」で始まる文字が script を閉じないよう、< は \u003c にする。
export function channelNameVars(root = ROOT) {
  const rows = loadCsv(join(root, "data"), "channels.csv").records;
  const names = Object.fromEntries(rows.filter((r) => r.label_en).map((r) => [r.channel_name, r.label_en]));
  const js = (v) => JSON.stringify(v).replace(/</g, "\\u003c");
  return { channel_names_json: js(names) };
}

export function llmsTxt(template, ips) {
  const live = ips.filter((x) => x.status === "live");
  const soon = ips.filter((x) => x.status === "soon");
  const join = (list) => (list.length <= 1 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);
  // 準備中の作品は英語の別名（例: Kimetsu no Yaiba）も添える
  const withAlt = (x) => {
    const alt = (x.alt.en || "").split(" · ")[0];
    return alt && /^[\x20-\x7E]+$/.test(alt) && alt !== x.name.en ? `${x.name.en} (${alt})` : x.name.en;
  };
  const status = [
    live.length ? `${join(live.map((x) => x.name.en))} ${live.length === 1 ? "is" : "are"} live` : "",
    soon.length ? `${join(soon.map(withAlt))} ${soon.length === 1 ? "is" : "are"} in preparation` : "",
].filter(Boolean).join("; ");
  const rights = live.map((x) => `for ${x.name.en}: ${joinList(x.rights.en, "en")}`).join("; ");
  const sections = live.map((x) => {
    const url = ORIGIN + x.path;
    const partial = x.coverage === "partial" ? " Only some items are listed so far: the ones confirmed from official sources." : "";
    return `### ${x.name.en} (live)
- [Browse the catalog](${url}): search by character, budget and category. Open an item with \`${url}#item=<sku_id>\`.${partial}
- [Listing checker](${url}check): paste a marketplace listing title (Japanese or English) to see which catalog item it most likely is, what the condition terms mean, and bootleg caution notes. Pasted text is not stored.
- Item pages: every ${x.name.en} catalog item has its own page at \`${url}item/<sku_id>\` (name, official status, original price, availability, sources, with Product structured data). Lists by product line and by character: [${url}browse](${url}browse). The full list is in the [sitemap](${ORIGIN}/sitemap.xml).`;
  }).join("\n\n");
  return template.replace("{{seriesStatus}}", status).replace("{{rights}}", rights).replace("{{seriesSections}}", sections);
}

// brand_only の品（data/listing_scope.csv、2026-11-30〜）は、作品ページの一覧・件数・ハブの件数に数えない
export function buildIpPages({ write = true, ips = loadIps(), root = ROOT, brandOnly = brandOnlySet(root), catalogRows = seriesVisible(loadCatalogRows(root), brandOnly) } = {}) {
  const tpl = (f) => readFileSync(join(root, "templates", "ip", f), "utf8");
  const templates = { "index.html": tpl("index.html"), "check.html": tpl("check.html") };
  const pages = [];
  const errors = [];
  for (const x of ips.filter((r) => r.status === "live")) {
    const cfg = loadIpConfig(x.ip, root);
    errors.push(...validateIpConfig(x, cfg));
    // JavaScript が動かないとき用の商品の一覧（2026-11-12、F-12）
    const extra = { ...channelNameVars(root), static_items: staticItemsHtml(x, catalogRows), event_links: bannersFor(x, root, catalogRows, { compact: true, ref: `${x.path.replace(/\//g, "")}-banner` }) };
    for (const [f, t] of Object.entries(templates)) pages.push({ ip: x.ip, file: join("web", x.path, f), html: renderIpPage(t, x, cfg, { file: `${x.ip}/${f}`, extra }) });
  }
  if (errors.length) throw new Error(errors.join("\n"));
  const ipsJson = JSON.stringify(publicIps(ips), null, 1) + "\n";
  const llms = llmsTxt(readFileSync(join(root, "templates", "llms.txt"), "utf8"), ips);
  // ハブ（トップ）と 404 ページ（2026-11-12〜 templates/ から作る）。作品のリンクと件数を、JavaScript なしでも読めるように書き込む
  const hub = renderShared(readFileSync(join(root, "templates", "hub.html"), "utf8"), {
    static_series: staticSeriesHtml(ips, catalogRows),
    static_meta: staticMetaText(ips, catalogRows),
    static_events: ips.filter((x) => x.status === "live").map((x) => bannersFor(x, root, catalogRows, { ref: "home-banner" })).join(""),
  }, "templates/hub.html");
  const notFound = renderShared(readFileSync(join(root, "templates", "404.html"), "utf8"), { series_links: seriesLinksHtml(ips) }, "templates/404.html");
  if (write) {
    for (const p of pages) {
      mkdirSync(join(root, p.file, ".."), { recursive: true });
      writeFileSync(join(root, p.file), p.html);
    }
    writeFileSync(join(root, "web", "ips.json"), ipsJson);
    writeFileSync(join(root, "web", "llms.txt"), llms);
    writeFileSync(join(root, "web", "index.html"), hub);
    writeFileSync(join(root, "web", "404.html"), notFound);
  }
  return { pages, ipsJson, llms, hub, notFound };
}

// ハブ・404 の差し込み（{{名前}} を値に）。値の無い差し込みが残っていたら止める。
function renderShared(template, vars, file) {
  const out = template.replace(/\{\{([a-z_]+)\}\}/g, (m, k) => (k in vars ? vars[k] : m));
  const left = out.match(/\{\{[a-z_]+\}\}/g);
  if (left) throw new Error(`${file}: 差し込む値がありません: ${[...new Set(left)].join(", ")}`);
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { pages } = buildIpPages();
  console.log(`✓ ${pages.length} series pages (${[...new Set(pages.map((p) => p.ip))].join(", ")}), web/ips.json, web/llms.txt`);
}
