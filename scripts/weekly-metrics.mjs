// 週次の数字（2026-12-03〜、claude/PM依頼_計測の直し_2026-12-03.md）。
// GitHub Actions（.github/workflows/weekly-metrics.yml）が毎週月曜 UTC 7:00 と手動実行で動かし、
// 合計の数字だけを GitHub の Issue「Weekly metrics」に1週1コメントで書く。
//
//   1. 外部リンクのクリック（Cloudflare KV の click:*。web-worker/clicks.ts が記録）：行き先の種類別・作品別
//   2. MCP の利用（Cloudflare KV の usage:*。src/worker.ts が記録）：ツール別・クライアント別。巡回・内部・Web版・外部に分ける
//   3. サイトの訪問（Cloudflare Web Analytics）：人のページビューを作品別に。取れなければ「取れない」と書く
//
// 1件ごとの中身・IP・個人を特定できるものは出さない（KV にもそもそも保存していない）。
// 以前の週次ダイジェストは https://merchgraph.app/api/clicks を外から読んでいたが、プロキシの 403 で読めなくなったため、
// Cloudflare の API から直接読む（読むのは GitHub Actions の中だけ）。
//
// 使い方（環境変数 CLOUDFLARE_API_TOKEN・CLOUDFLARE_ACCOUNT_ID が要る）:
//   node scripts/weekly-metrics.mjs --days 7                 # 直近7日の表を標準出力へ
//   node scripts/weekly-metrics.mjs --days 7 --days 30       # 直近7日と30日（初回の基準）
//   node scripts/weekly-metrics.mjs --days 7 --post           # Issue「Weekly metrics」にコメントする（gh CLI と GH_TOKEN が要る）
//   node scripts/weekly-metrics.mjs --hours 48 --post         # 直近48時間（投稿の効果を見る手動の集計。2026-12-03〜）
//
// 4. 流入の印（?ref=）別のページ表示（KV の ref:*。web-worker/refs.ts が1時間ごとの合計を記録。2026-12-03〜）
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { parseCsv } from "./lib/csv.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const API = "https://api.cloudflare.com/client/v4";
export const ISSUE_TITLE = "Weekly metrics";

// ---- 分類 ----
export const CLICK_KIND_LABELS = { source: "出典", market: "フリマ検索", proxy: "代行", shop: "公式ショップ・小売", brand: "ファンブランドの店" };

// 巡回（死活監視・登録サイトの点検・ボット）のクライアント名。clientLabel（src/lib/usage-log.ts）の名前に当てる
// 2026-12-03 の初回で見えた名前（kitscout-livecheck・agent-index・mcp-ad-measurement）も入れた。
// curl・node・python-httpx などの汎用の名前は、人が試している場合もあるので外部に数える。
export const CRAWLER_RE = /mcpbeat|uptime|monitor|health|livecheck|pingdom|statuscake|checkly|bot|crawl|spider|scan|probe|measurement|agent-index|smithery|glama|pulsemcp|mcp-?registry/i;

/** MCP の呼び出しの分け方：internal（内部）／crawler（巡回）／web（Web版の画面から）／external（外部） */
export function callerGroup(e) {
  if (e.caller === "internal") return "internal";
  const c = String(e.client ?? "");
  if (c === "merchgraph-web") return "web";
  if (CRAWLER_RE.test(c)) return "crawler";
  return "external";
}
export const GROUP_LABELS = { external: "外部", internal: "内部", crawler: "巡回", web: "Web版の画面から" };

/** click:<日時>:<種類>:<作品>:<ドメイン>:<乱数>（web-worker/clicks.ts の parseClickKey と同じ形） */
export function parseClickKey(name) {
  const m = /^click:(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z):([a-z]+):([a-z0-9-]+):([a-z0-9.-]+):[A-Za-z0-9-]+$/.exec(name);
  return m ? { at: m[1], k: m[2], ip: m[3], d: m[4] } : null;
}

const bump = (o, k, n = 1) => (o[k] = (o[k] ?? 0) + n);

export function summarizeClicks(names, sinceMs) {
  const out = { total: 0, by_kind: Object.fromEntries(Object.keys(CLICK_KIND_LABELS).map((k) => [k, 0])), by_series: {} };
  for (const n of names) {
    const c = parseClickKey(n);
    if (!c || Date.parse(c.at) < sinceMs) continue;
    out.total++;
    bump(out.by_kind, c.k);
    bump(out.by_series, c.ip);
  }
  return out;
}

export function summarizeUsage(entries, sinceMs) {
  const out = { total: 0, by_group: { external: 0, internal: 0, crawler: 0, web: 0 }, by_tool: {}, by_client: {}, tool_by_group: {} };
  for (const e of entries) {
    if (!e || !e.at || Date.parse(e.at) < sinceMs) continue;
    const g = callerGroup(e);
    out.total++;
    bump(out.by_group, g);
    bump(out.by_tool, e.tool ?? "?");
    bump(out.by_client, `${e.client ?? "(記録なし)"}`);
    out.tool_by_group[g] ??= {};
    bump(out.tool_by_group[g], e.tool ?? "?");
  }
  return out;
}

/** ref:<YYYY-MM-DDTHH>:<印>:<場所>:<h|b>（web-worker/refs.ts の parseRefKey と同じ形） */
export function parseRefKey(name) {
  const m = /^ref:(\d{4}-\d{2}-\d{2}T\d{2}):([a-z0-9-]{1,32}):([a-z0-9-]{1,60}):([hb])$/.exec(name);
  return m ? { hour: m[1], ref: m[2], area: m[3], bot: m[4] === "b" } : null;
}
const refKeyTime = (name) => { const r = parseRefKey(name); return r ? Date.parse(`${r.hour}:00:00Z`) : NaN; };

/** rows: [{ name: KV のキー, count: その1時間の件数 }]。since より後に始まる1時間の分を数える */
export function summarizeRefs(rows, sinceMs) {
  const out = { human: 0, bot: 0, by_ref: {}, by_ref_area: {}, by_ref_bot: {} };
  const from = Math.floor(sinceMs / 3600000) * 3600000; // 途中から始まる1時間も含める
  for (const { name, count } of rows) {
    const r = parseRefKey(name);
    if (!r || !(count > 0) || Date.parse(`${r.hour}:00:00Z`) < from) continue;
    if (r.bot) {
      out.bot += count;
      bump(out.by_ref_bot, r.ref, count);
    } else {
      out.human += count;
      bump(out.by_ref, r.ref, count);
      bump(out.by_ref_area, `${r.ref} → ${r.area}`, count);
    }
  }
  return out;
}

/** refclick:<YYYY-MM-DDTHH>:<印>:<行き先の種類>（web-worker/refs.ts。2026-12-03〜）。印つきで来た人の外部リンクのクリック */
export function summarizeRefClicks(rows, sinceMs) {
  const out = { total: 0, by_ref_kind: {} };
  const from = Math.floor(sinceMs / 3600000) * 3600000;
  for (const { name, count } of rows) {
    const m = /^refclick:(\d{4}-\d{2}-\d{2}T\d{2}):([a-z0-9-]{1,32}):([a-z]+)$/.exec(name);
    if (!m || !(count > 0) || Date.parse(`${m[1]}:00:00Z`) < from) continue;
    out.total += count;
    bump(out.by_ref_kind, `${m[2]} → ${CLICK_KIND_LABELS[m[3]] ?? m[3]}`, count);
  }
  return out;
}

// ---- Cloudflare API ----
async function cf(path, init = {}) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error("CLOUDFLARE_API_TOKEN がありません");
  const res = await fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  if (!res.ok) throw new Error(`Cloudflare API ${res.status} ${path.split("?")[0]}: ${typeof body === "string" ? body.slice(0, 200) : JSON.stringify(body.errors ?? body).slice(0, 300)}`);
  return body;
}

function kvNamespaceId() {
  if (process.env.KV_NAMESPACE_ID) return process.env.KV_NAMESPACE_ID;
  const m = /binding\s*=\s*"KH_KV"\s*\n\s*id\s*=\s*"([0-9a-f]+)"/.exec(readFileSync(join(ROOT, "wrangler.toml"), "utf8"));
  if (!m) throw new Error("wrangler.toml から KH_KV の id を読めません");
  return m[1];
}

async function listKeys(prefix) {
  const acc = process.env.CLOUDFLARE_ACCOUNT_ID;
  const ns = kvNamespaceId();
  const names = [];
  let cursor = "";
  for (let i = 0; i < 500; i++) {
    const q = new URLSearchParams({ prefix, limit: "1000", ...(cursor ? { cursor } : {}) });
    const r = await cf(`/accounts/${acc}/storage/kv/namespaces/${ns}/keys?${q}`);
    names.push(...r.result.map((k) => k.name));
    cursor = r.result_info?.cursor || "";
    if (!cursor) break;
  }
  return names;
}

async function getValues(keys) {
  const acc = process.env.CLOUDFLARE_ACCOUNT_ID;
  const ns = kvNamespaceId();
  const values = [];
  const one = async (k) => {
    try {
      const res = await fetch(`${API}/accounts/${acc}/storage/kv/namespaces/${ns}/values/${encodeURIComponent(k)}`, { headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` } });
      return res.ok ? await res.text() : null;
    } catch {
      return null;
    }
  };
  // まず100件ずつまとめて読む。使えなければ1件ずつ（同時に8件まで）
  let bulk = true;
  for (let i = 0; i < keys.length; i += 100) {
    const chunk = keys.slice(i, i + 100);
    if (bulk) {
      try {
        const r = await cf(`/accounts/${acc}/storage/kv/namespaces/${ns}/bulk/get`, { method: "POST", body: JSON.stringify({ keys: chunk, type: "text" }) });
        const v = r.result?.values ?? {};
        for (const k of chunk) values.push(v[k] ?? null);
        continue;
      } catch {
        bulk = false;
      }
    }
    for (let j = 0; j < chunk.length; j += 8) values.push(...(await Promise.all(chunk.slice(j, j + 8).map(one))));
  }
  return values;
}

export function expandUsage(values) {
  const out = [];
  for (const v of values) {
    if (!v) continue;
    try {
      const x = JSON.parse(v);
      for (const e of Array.isArray(x) ? x : [x]) out.push(e);
    } catch {
      /* 壊れた値は数えない */
    }
  }
  return out;
}

/** usage:<日時>:<乱数> の日時が since より前なら読まない（値を読む回数を減らす） */
const keyTime = (name) => Date.parse(name.split(":").slice(1, -1).join(":"));

// ---- 作品の path（ページビューを作品に振り分ける） ----
export function seriesPaths() {
  const rows = parseCsv(readFileSync(join(ROOT, "data/ips.csv"), "utf8"));
  const h = rows[0];
  const col = (r, c) => r[h.indexOf(c)] ?? "";
  const out = [];
  for (const r of rows.slice(1)) {
    if (col(r, "status") !== "live") continue;
    for (const p of [col(r, "path"), ...col(r, "path_aliases").split("|")].filter(Boolean)) out.push([p, col(r, "ip")]);
  }
  return out.sort((a, b) => b[0].length - a[0].length);
}
export function seriesOfPath(path, paths) {
  for (const [p, ip] of paths) if (path === p.replace(/\/$/, "") || path.startsWith(p)) return ip;
  if (path.startsWith("/brands")) return "(ブランドのページ)";
  if (path === "/" || path === "") return "(トップ)";
  return "(そのほか)";
}

async function pageViews(hours) {
  const acc = process.env.CLOUDFLARE_ACCOUNT_ID;
  const until = new Date();
  const since = new Date(until.getTime() - hours * 3600000);
  const query = `query($acc: String!, $since: Time!, $until: Time!) {
    viewer { accounts(filter: { accountTag: $acc }) {
      rumPageloadEventsAdaptiveGroups(limit: 5000, filter: { datetime_geq: $since, datetime_lt: $until, requestHost: "merchgraph.app" }) {
        count
        dimensions { requestPath }
      }
    } }
  }`;
  try {
    const r = await cf("/graphql", { method: "POST", body: JSON.stringify({ query, variables: { acc, since: since.toISOString(), until: until.toISOString() } }) });
    if (r.errors?.length) return { ok: false, reason: r.errors.map((e) => e.message).join("; ").slice(0, 200) };
    const groups = r.data?.viewer?.accounts?.[0]?.rumPageloadEventsAdaptiveGroups ?? [];
    if (!groups.length) return { ok: false, reason: "Web Analytics のページビューが0件（merchgraph.app で Web Analytics が有効になっていない可能性）" };
    const paths = seriesPaths();
    const by = {};
    let total = 0;
    for (const g of groups) {
      total += g.count;
      bump(by, seriesOfPath(g.dimensions.requestPath, paths), g.count);
    }
    return { ok: true, total, by_series: by };
  } catch (e) {
    return { ok: false, reason: String(e.message).slice(0, 200) };
  }
}

// ---- 表にする ----
const table = (title, obj, labels = {}) => {
  const rows = Object.entries(obj).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return [`| ${title} | 件数 |`, "|---|---:|", ...(rows.length ? rows.map(([k, v]) => `| ${labels[k] ?? k} | ${v} |`) : ["| （無し） | 0 |"])].join("\n");
};

/** 期間の見出し：3日以上で24時間の倍数は「N日」、それ以外は「N時間」。数字だけ渡されたら日数として読む（以前の呼び方） */
export const periodLabel = (hours) => (hours >= 72 && hours % 24 === 0 ? `${hours / 24}日` : `${hours}時間`);

export function renderPeriod(period, clicks, usage, pv, { internalSeen, refs = null }) {
  const label = typeof period === "number" ? `${period}日` : period;
  const lines = [`### 直近${label}`, ""];
  if (refs) {
    lines.push(`**流入の印（?ref=）別のページ表示：人 ${refs.human}件・リンクの下見のボット ${refs.bot}件**`, "", table("印（人）", refs.by_ref), "");
    if (Object.keys(refs.by_ref_area).length) lines.push(table("印 × ページの場所（人）", refs.by_ref_area), "");
    if (refs.bot) lines.push(table("印（ボット：X・Discord などのリンクの下見）", refs.by_ref_bot), "");
    if (refs.clicks) lines.push(`印つきで来た人の外部リンクのクリック：${refs.clicks.total}件`, "", table("印 × 行き先の種類", refs.clicks.by_ref_kind), "");
  }
  lines.push(`**外部リンクのクリック：${clicks.total}件**`, "", table("行き先の種類", clicks.by_kind, CLICK_KIND_LABELS), "", table("作品", clicks.by_series), "");
  lines.push(`**MCP の利用：${usage.total}件**`, "");
  if (internalSeen) {
    lines.push(table("呼び出し元", usage.by_group, GROUP_LABELS), "");
  } else {
    // 内部用の接続先（?src=internal）がまだ使われていない間は、内部と外部を分けられない
    const g = usage.by_group;
    lines.push(table("呼び出し元", { "外部・内部（区別なし）": g.external + g.internal, 巡回: g.crawler, "Web版の画面から": g.web }), "");
    lines.push("※ 内部用の接続先（`/mcp?src=internal`）からの呼び出しがまだ無いため、内部と外部は合算（区別なし）。", "");
  }
  lines.push(table("ツール（全体）", usage.by_tool), "");
  for (const g of ["external", "internal", "crawler", "web"]) {
    if (usage.tool_by_group[g] && (internalSeen || g === "crawler" || g === "web")) lines.push(table(`ツール（${GROUP_LABELS[g]}）`, usage.tool_by_group[g]), "");
  }
  if (!internalSeen && (usage.tool_by_group.external || usage.tool_by_group.internal)) {
    const merged = {};
    for (const g of ["external", "internal"]) for (const [k, v] of Object.entries(usage.tool_by_group[g] ?? {})) bump(merged, k, v);
    lines.push(table("ツール（外部・内部、区別なし）", merged), "");
  }
  lines.push(table("クライアント名（User-Agent の先頭の語）", usage.by_client), "");
  lines.push(pv.ok ? `**サイトの訪問（人のページビュー、Cloudflare Web Analytics）：${pv.total}件**\n\n${table("作品", pv.by_series)}` : `**サイトの訪問：取れない**（${pv.reason}）`, "");
  return lines.join("\n");
}

async function collect(hoursList) {
  const maxHours = Math.max(...hoursList);
  const now = Date.now();
  const sinceMax = now - maxHours * 3600000;
  const clickNames = await listKeys("click:");
  const usageNames = (await listKeys("usage:")).filter((n) => !(keyTime(n) < sinceMax - 86400000));
  const usage = expandUsage(await getValues(usageNames));
  const internalSeen = usage.some((e) => e.caller === "internal");
  // 流入の印（web-worker/refs.ts）：キーは1時間ごとの合計。値（件数）を読む
  const refNames = (await listKeys("ref:")).filter((n) => { const t = refKeyTime(n); return !(t < sinceMax - 3600000); });
  const refValues = await getValues(refNames);
  const refRows = refNames.map((name, i) => ({ name, count: Number(refValues[i]) || 0 }));
  const refClickNames = (await listKeys("refclick:")).filter((n) => { const t = Date.parse(`${n.split(":")[1]}:00:00Z`); return !(t < sinceMax - 3600000); });
  const refClickValues = await getValues(refClickNames);
  const refClickRows = refClickNames.map((name, i) => ({ name, count: Number(refClickValues[i]) || 0 }));
  const parts = [];
  for (const h of hoursList) {
    const since = now - h * 3600000;
    parts.push(renderPeriod(periodLabel(h), summarizeClicks(clickNames, since), summarizeUsage(usage, since), await pageViews(h), { internalSeen, refs: { ...summarizeRefs(refRows, since), clicks: summarizeRefClicks(refClickRows, since) } }));
  }
  return { body: parts.join("\n"), internalSeen };
}

function post(body) {
  const repo = process.env.GITHUB_REPOSITORY;
  const gh = (args) => execFileSync("gh", args, { encoding: "utf8" }).trim();
  const found = JSON.parse(gh(["issue", "list", "--repo", repo, "--state", "all", "--search", `"${ISSUE_TITLE}" in:title`, "--json", "number,title", "--limit", "20"]));
  let num = found.find((i) => i.title === ISSUE_TITLE)?.number;
  if (!num) {
    const url = gh(["issue", "create", "--repo", repo, "--title", ISSUE_TITLE, "--body", "週次の数字（scripts/weekly-metrics.mjs、毎週月曜 UTC 7:00）。1週1コメント。合計の数字だけで、1件ごとの記録・IP・個人を特定できるものは書かない。"]);
    num = Number(url.split("/").pop());
  }
  const file = join(tmpdir(), `weekly-metrics-${Date.now()}.md`);
  writeFileSync(file, body);
  return gh(["issue", "comment", String(num), "--repo", repo, "--body-file", file]);
}

async function main() {
  const args = process.argv.slice(2);
  // 期間：--days N（日）と --hours N（時間）。何度でも並べられる。無ければ直近7日
  const hoursList = args.flatMap((a, i) => (a === "--days" ? [Number(args[i + 1]) * 24] : a === "--hours" ? [Number(args[i + 1])] : [])).filter((n) => n > 0);
  if (!hoursList.length) hoursList.push(7 * 24);
  const manual = args.includes("--hours");
  const label = args.includes("--baseline") ? "週次の数字（初回の基準）" : manual ? `手動の集計（${hoursList.map((h) => `直近${periodLabel(h)}`).join("・")}）` : "週次の数字";
  const today = new Date().toISOString().slice(0, 10);
  const { body } = await collect(hoursList);
  const full = [`## ${today} ${label}`, "", `集計：${new Date().toISOString().slice(0, 16)}Z 時点から遡って数えた。合計の数字だけ（1件ごとの記録・IP・個人を特定できるものは載せない）。`, "", body].join("\n");
  console.log(full);
  if (args.includes("--post")) console.log(`\n投稿しました: ${post(full)}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
