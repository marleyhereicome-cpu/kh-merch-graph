// 催し（展覧会など）のグッズのまとめページ（2026-12-03〜、claude/PM依頼_KH展グッズの英語ページ_2026-12-03.md）。
//
// 催しの情報（会期・会場・入場券・公式のリンク・グッズの絞り方）は ip-config/<ip>/events.json に書く。
// グッズの一覧は catalog.csv から、下の match の決まりで毎回選び直す。グッズの行が増えれば、ページも自動で増える。
//
// match（どれか1つに当たれば、その催しのグッズ）
//   line_prefixes   line_id がこの文字で始まる（例: kh-25th-exhibition）
//   source_contains source_url にこの文字が入っている（例: 公式サイトの kh25th-exhibition）
//   name_contains   name_ja・name_en にこの文字が入っている（大文字・小文字は区別しない）
//   include         sku_id を直接指定（上で拾えない行を足す）
//   exclude         sku_id を直接指定（上で拾ったが、この催しのグッズではない行を外す）
// 対象は events.json を置いた作品（ip）の行だけ。
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function loadEvents(ip, root) {
  const f = join(root, "ip-config", ip, "events.json");
  if (!existsSync(f)) return [];
  return (JSON.parse(readFileSync(f, "utf8")).events ?? []).map((e) => ({ ...e, ip }));
}

const lc = (v) => String(v ?? "").toLowerCase();

export function eventItems(event, catalog) {
  const m = event.match ?? {};
  const inc = new Set(m.include ?? []);
  const exc = new Set(m.exclude ?? []);
  return catalog.filter((s) => {
    if (s.ip !== event.ip || exc.has(s.sku_id)) return false;
    if (inc.has(s.sku_id)) return true;
    if ((m.line_prefixes ?? []).some((p) => String(s.line_id ?? "").startsWith(p))) return true;
    if ((m.source_contains ?? []).some((p) => lc(s.source_url).includes(lc(p)))) return true;
    const names = `${lc(s.name_ja)} ${lc(s.name_en)}`;
    return (m.name_contains ?? []).some((p) => names.includes(lc(p)));
  });
}

// どこで買えるか。データの列（acquisition_type・availability_hint・typical_channels）と、名前・notes の言葉から決める。
// 上から順に当てる。group は一覧の並びの順（同じ group は名前順）。
export const WHERE = {
  online: { group: 1, label: "At the venue and by online pre-order", short: "Venue + online" },
  venue: { group: 2, label: "Venue only (sold at the exhibition)", short: "Venue only" },
  ticket: { group: 3, label: "Comes with a ticket-and-goods bundle (sold with admission)", short: "Ticket bundle" },
  bonus: { group: 4, label: "Admission bonus: free with a ticket, not for sale", short: "Admission bonus" },
  unknown: { group: 5, label: "Where it is sold: see the official announcement", short: "See announcement" },
};
const ONLINE_CHANNELS = new Set(["e-store", "amazon_jp", "tokyo_otaku_mode", "crunchyroll_store"]);
// 通販が無いことを表す言い回し（「通販なし」「通販無し」「通販ナシ」「通販はありません」「通販の予定はない」「オンライン販売は行わない」など）
const NO_ONLINE = /(?:通販|オンライン販売|オンラインショップ|事後通販|ネット販売)(?:は|の)?(?:予定(?:は|も)?)?(?:なし|無し|ナシ|ない|無い|ありません|行わない|行いません|しない|しません|予定はない|予定はありません|予定なし|対象外)|not (?:be )?(?:sold|available) online|no online sale|venue only/i;
export function whereToBuy(s) {
  const text = `${s.name_ja ?? ""} ${s.name_en ?? ""} ${s.variant ?? ""} ${s.notes ?? ""}`;
  // グッズ付き入場券（有料の入場券とセットの品）は、acquisition_type=bonus でも入場特典（無料）より先に見る（2026-12-03）
  if (/グッズ付き入場券|グッズ付入場券|goods[- ]included ticket|ticket with goods|goods ticket|ticket bundle/i.test(text)) return { key: "ticket", ...WHERE.ticket };
  if (/入場特典|来場者特典|admission bonus|entry bonus|visitor bonus|admission gift/i.test(text) || ["novelty", "bonus"].includes(s.acquisition_type)) return { key: "bonus", ...WHERE.bonus };
  const noOnline = NO_ONLINE.test(text);
  const channels = String(s.typical_channels ?? "").split("|").map((x) => x.trim().toLowerCase());
  const online = !noOnline && (/事前通販|通販|オンライン(?:ショップ|販売)|online (?:shop|sale|pre-?order)|pre-?order/i.test(text) || channels.some((c) => ONLINE_CHANNELS.has(c)));
  if (online) return { key: "online", ...WHERE.online };
  if (noOnline || s.availability_hint === "event_only" || s.acquisition_type === "event" || /会場限定|会場販売|会場のみ/.test(text)) return { key: "venue", ...WHERE.venue };
  return { key: "unknown", ...WHERE.unknown };
}

/** 作品ページ・トップに出す、催しのページへのリンク（1行）。link_until を過ぎた催しは出さない */
export function eventLinks(events, today = new Date().toISOString().slice(0, 10)) {
  return events.filter((e) => !e.link_until || today <= e.link_until);
}
export const eventPath = (series, e) => `${series.path}${e.slug}`;
