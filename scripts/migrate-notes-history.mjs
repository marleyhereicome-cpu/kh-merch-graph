// notes の作業の記録を data/notes_history.csv へ移す（1回だけのスクリプト。2026-12-03、
// claude/PM依頼_notesの作業記録を別ファイルへ_2026-12-03.md）。記録のために scripts/ に残す。
//
//   node scripts/migrate-notes-history.mjs            # 何をどれだけ移すかを数えるだけ（ファイルは変えない）
//   node scripts/migrate-notes-history.mjs --write    # catalog.csv・product_lines.csv の notes を書き換え、notes_history.csv に足す
//   node scripts/migrate-notes-history.mjs --facts <file>   # 役に立つ事実の一覧（Markdown）を書き出す
//
// 移すもの
//   形1：「[YYYY-MM-DD ラベル] 本文」「[YYYY-MM-DD] 本文」の区間（次の「[YYYY-MM-DD」の手前まで）。
//   形2：作業のメモと分かる決まった言い回しだけ（FORM2 の一覧）。形が決まっていない文は動かさない。
//        「画像: <URL>」は、その URL が web/<作品>/images.json に入っているときだけ外す。
// 行は消さない。notes 以外の列は変えない（formatCsv で書き戻すと、ほかの部分は1バイトも変わらない）。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatCsv, parseCsv } from "./lib/csv.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
export const HISTORY_COLUMNS = ["key", "file", "date", "label", "text"];

// 形1
const FORM1_START = /\[(\d{4}-\d{2}-\d{2})/g;
const FORM1_HEAD = /^\[(\d{4}-\d{2}-\d{2})\s*([^\]]*)\]\s*/;

// 形2：作業のメモの決まった言い回し（kind は notes_history.csv の label に入れる）
const DATE_IN = /(\d{4}-\d{2}-\d{2})/;
export const FORM2 = [
  { kind: "発掘の記録", re: /商品コレクトミッション（[A-Z]+-\d+）で発掘。/g },
  { kind: "発掘の記録", re: /(?:オートパイロット)?第\d+便(?:\((?:\d{4}-\d{2}-\d{2}|並列調査)\))?(?:新規発見|で発見|発見)。/g },
  { kind: "発掘の記録", re: /オートパイロット第\d+便。/g },
  { kind: "発掘の記録", re: /第\d+便までのブロックリストに無い新規ブランド。/g },
  { kind: "確認の記録", re: /第\d+便\((?:\d{4}-\d{2}-\d{2}|並列調査|並列調査サブエージェント)\)で(?:確認|裏取り|解決)。/g },
  { kind: "確認の記録", re: /自動タスク第\d+便\(\d{4}-\d{2}-\d{2}\)で、一次情報[^。]*verified=falseだった点を、[^。]*。(?:msrp_jpy等のデータ変更なし。)?/g },
  { kind: "取得時点", re: /（取得時点では[^）]*）。?/g },
  { kind: "セッションへの依頼", re: /[^。\s]*データマージ専用セッションで(?:判断|確認・修正)してほしい[^。]*。/g },
  { kind: "推測値", re: /line_idは推測値。/g },
  // product_lines：「2026-11-12 ONE PIECE 第3便で作成（単品ライン）。」など
  { kind: "作成の記録", re: /\d{4}-\d{2}-\d{2} [^。\[]{0,30}?(?:第\d+便|無人マージ)[^。\[]{0,30}?作成[^。\[]*。/g },
];
// 「画像: <URL>」（後ろの「（3種共通の集合写真）。」のような写真の補足も一緒に移す）
const IMAGE_RE = /画像[:：]\s*(https?:\/\/[^\s　。、（）()]+)([。、]?)(\s*（[^）]*写真[^）]*）。?)?/g;

const tidy = (s) => s.replace(/[ \t　]{2,}/g, " ").replace(/^\s+|\s+$/g, "");

function loadImageUrls() {
  const urls = new Set();
  const ips = parseCsv(readFileSync(join(DATA, "ips.csv"), "utf8"));
  const h = ips[0];
  for (const r of ips.slice(1)) {
    const images = r[h.indexOf("images")];
    if (!images) continue;
    const file = join(ROOT, "web", images.replace(/^\//, ""));
    if (!existsSync(file)) continue;
    for (const v of Object.values(JSON.parse(readFileSync(file, "utf8")))) if (typeof v === "string") urls.add(v);
  }
  return urls;
}

/** 1つの notes を、残す文と移す記録に分ける */
export function splitNotes(notes, imageUrls) {
  const moved = [];
  const imageMissing = [];
  let text = notes;

  // 形1：最初の「[YYYY-MM-DD」から後ろを区間ごとに切り出す
  const starts = [...text.matchAll(FORM1_START)].map((m) => m.index);
  if (starts.length) {
    const head = text.slice(0, starts[0]);
    starts.forEach((st, i) => {
      const seg = text.slice(st, i + 1 < starts.length ? starts[i + 1] : text.length);
      const m = FORM1_HEAD.exec(seg);
      moved.push({ form: "形1", date: m ? m[1] : "", label: m ? tidy(m[2]) : "", text: tidy(m ? seg.slice(m[0].length) : seg) });
    });
    text = head;
  }

  // 形2：決まった言い回し
  for (const { kind, re } of FORM2) {
    text = text.replace(re, (hit) => {
      moved.push({ form: "形2", kind, date: (DATE_IN.exec(hit) || [])[1] || "", label: kind, text: tidy(hit) });
      return " ";
    });
  }
  text = text.replace(IMAGE_RE, (hit, url, _punct, extra) => {
    if (!imageUrls.has(url)) {
      imageMissing.push(url);
      return hit;
    }
    moved.push({ form: "形2", kind: "画像URL", date: "", label: "画像URL", text: tidy(`画像: ${url}${extra || ""}`) });
    return " ";
  });

  return { notes: tidy(text), moved, imageMissing };
}

// 形1の区間のうち、利用者にも意味のある事実を含むもの（一覧に載せる。notes 本文への書き直しはデータマージが別の依頼で行う）
const FACT_RE = /価格|定価|推定|発売|未確認|販売店|メーカー公式|公式ページ|生産終了|Vaulted|税込|予約|サイズ|再販|限定/;
function rewriteHint(t) {
  if (/店の販売価格/.test(t) && /メーカー定価は未確認/.test(t)) return "店の販売価格（メーカー定価は未確認）。";
  if (/メーカー公式の商品ページが見つからない|メーカー公式ページなし/.test(t)) return "出典は販売店の商品ページ（メーカー公式ページなし）。";
  if (/推定価格/.test(t)) return "価格は推定（メーカー定価は未確認）。";
  const first = t.split(/(?<=。)/)[0];
  return first.length > 60 ? `${first.slice(0, 58)}…` : first;
}

function migrate(file, keyCol, imageUrls, write) {
  const path = join(DATA, `${file}.csv`);
  const raw = readFileSync(path, "utf8");
  const rows = parseCsv(raw);
  const h = rows[0];
  const ki = h.indexOf(keyCol);
  const ni = h.indexOf("notes");
  const history = [];
  const facts = [];
  const missing = [];
  const counts = {};
  let emptied = 0;
  let changedRows = 0;
  for (const r of rows.slice(1)) {
    const before = r[ni] ?? "";
    const { notes, moved, imageMissing } = splitNotes(before, imageUrls);
    for (const u of imageMissing) missing.push({ key: r[ki], file, url: u });
    if (!moved.length) continue;
    changedRows++;
    if (!notes && before.trim()) emptied++;
    r[ni] = notes;
    for (const m of moved) {
      const k = m.form === "形1" ? `形1:${m.label || "（ラベル無し）"}` : `形2:${m.kind}`;
      counts[k] = (counts[k] || 0) + 1;
      history.push([r[ki], file === "catalog" ? "catalog" : "product_lines", m.date, m.label, m.text]);
      if (file === "catalog" && m.form === "形1" && FACT_RE.test(m.text)) facts.push({ key: r[ki], text: `[${m.date}${m.label ? ` ${m.label}` : ""}] ${m.text}`, hint: rewriteHint(m.text) });
    }
  }
  if (write) writeFileSync(path, formatCsv(rows), "utf8");
  return { file, rows: rows.length - 1, changedRows, emptied, moved: history.length, counts, history, facts, missing };
}

function main() {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const factsOut = args.includes("--facts") ? args[args.indexOf("--facts") + 1] : null;
  const imageUrls = loadImageUrls();
  const results = [migrate("catalog", "sku_id", imageUrls, write), migrate("product_lines", "line_id", imageUrls, write)];
  const histPath = join(DATA, "notes_history.csv");
  const prev = existsSync(histPath) ? parseCsv(readFileSync(histPath, "utf8")) : [HISTORY_COLUMNS];
  const all = [...prev, ...results.flatMap((r) => r.history)];
  if (write) writeFileSync(histPath, formatCsv(all), "utf8");
  for (const r of results) {
    console.log(`${r.file}: ${r.rows}行のうち ${r.changedRows}行から ${r.moved}件を移す（notes が空になる行 ${r.emptied}）`);
    for (const [k, v] of Object.entries(r.counts).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${v}`);
    if (r.missing.length) console.log(`  画像URLが images.json に無いため外さなかった: ${r.missing.length}件`);
  }
  const facts = results.flatMap((r) => r.facts);
  console.log(`役に立つ事実の一覧: ${facts.length}件`);
  console.log(`notes_history.csv: ${prev.length - 1} → ${all.length - 1}行`);
  if (factsOut) {
    const esc = (s) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
    const missing = results.flatMap((r) => r.missing);
    writeFileSync(
      factsOut,
      [
        "# notes の役に立つ事実：一覧（2026-12-03）",
        "",
        "notes の作業の記録（形1「[YYYY-MM-DD …] 本文」）を data/notes_history.csv へ移したときに、利用者にも意味のある事実を含んでいた区間の一覧。",
        "記録としては notes_history.csv に移した。notes 本文への書き直しは、データマージ専用セッションが別の依頼で行う（下の「短い書き直し案」は機械で作った叩き台）。",
        "",
        `件数：${facts.length}`,
        "",
        "| sku_id | 元の文 | 短い書き直し案 |",
        "|---|---|---|",
        ...facts.map((f) => `| ${f.key} | ${esc(f.text)} | ${esc(f.hint)} |`),
        "",
        missing.length ? `## 画像URLが images.json に無いため notes から外さなかった行（${missing.length}件）\n\n| key | file | URL |\n|---|---|---|\n${missing.map((m) => `| ${m.key} | ${m.file} | ${m.url} |`).join("\n")}\n` : "## 画像URLが images.json に無いため notes から外さなかった行\n\n無し。\n",
      ].join("\n")
    );
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
