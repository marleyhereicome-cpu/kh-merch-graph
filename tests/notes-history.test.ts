// notes の作業の記録を data/notes_history.csv へ移した（2026-12-03、claude/PM依頼_notesの作業記録を別ファイルへ_2026-12-03.md）。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { splitNotes, HISTORY_COLUMNS } from "../scripts/migrate-notes-history.mjs";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { parseCsv } from "../scripts/lib/csv.mjs";
import worker, { type Env } from "../src/worker.js";
import { catalog, productLines } from "../src/lib/store.js";

const WORK_LOG = /\[20\d{2}-\d{2}-\d{2}|画像[:：]\s*http|セッションで判断/;

const env: Env = {
  KH_KV: { async get() { return null; }, async put() {} },
  RATE_LIMITER: { async limit() { return { success: true }; } },
};
async function explain(sku_id: string) {
  const res = await worker.fetch(
    new Request("https://example.com/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "explain_product", arguments: { sku_id } } }),
    }),
    env
  );
  const body = (await res.json()) as { result: { content: { text: string }[] } };
  return JSON.parse(body.result.content[0].text);
}

describe("notes carry no work log", () => {
  it("explain_product's notes have no [20.. records, no 'image: http' and no 'session to decide'", async () => {
    for (const sku of ["sixon-kh-battle-trophy-pins-set", "kh-artmuseum-tradingcards-2026", "jumpichiban-kny-minicorps-fullgraphicshirt-sanemi", "famima-kh-25th-cupcoffee-tumbler-book-yokan"]) {
      const r = await explain(sku);
      expect(r.notes, sku).not.toMatch(WORK_LOG);
    }
  });
  it("no catalog row's notes (what explain_product returns) has a [20.. record or 'session to decide'", () => {
    for (const s of catalog) {
      expect(s.notes, s.sku_id).not.toMatch(/\[20\d{2}-\d{2}-\d{2}|セッションで判断/);
    }
    for (const l of productLines) expect(l.notes, l.line_id).not.toMatch(/\[20\d{2}-\d{2}-\d{2}/);
  });
});

describe("data/notes_history.csv", () => {
  const rows = parseCsv(readFileSync("data/notes_history.csv", "utf8")) as string[][];
  it("has the agreed columns, and every row has 5 fields with a known key and file", () => {
    expect(rows[0]).toEqual(HISTORY_COLUMNS);
    expect(rows[0]).toEqual(["key", "file", "date", "label", "text"]);
    // key は data/*.csv の行と照らす（取り下げ（withdrawn）の品は src/data/*.json に無いが、行と記録は残す。2026-12-07〜）
    const col = (file: string) => { const t = parseCsv(readFileSync(file, "utf8")) as string[][]; return new Set(t.slice(1).map((r) => r[t[0].indexOf(file.includes("catalog") ? "sku_id" : "line_id")])); };
    const keys = { catalog: col("data/catalog.csv"), product_lines: col("data/product_lines.csv") };
    expect(rows.length).toBeGreaterThan(2000);
    for (const r of rows.slice(1)) {
      expect(r).toHaveLength(5);
      expect(["catalog", "product_lines"]).toContain(r[1]);
      expect(keys[r[1] as "catalog" | "product_lines"].has(r[0]), `${r[1]}:${r[0]}`).toBe(true);
      expect(r[2]).toMatch(/^(\d{4}-\d{2}-\d{2})?$/);
      expect(r[4].length).toBeGreaterThan(0);
    }
  });
  it("is not shipped to the site or the MCP (build:data does not turn it into JSON)", () => {
    expect(readFileSync("scripts/build-data.mjs", "utf8")).not.toContain("notes_history");
  });
});

describe("splitNotes (the one-time migration)", () => {
  const urls = new Set(["https://example.com/a.jpg"]);
  it("moves [date label] records, fixed work phrases and known image URLs; keeps user-facing text", () => {
    const r = splitNotes(
      "店の販売価格。line_idは推測値。商品コレクトミッション（SUGOI-015）で発掘。画像: https://example.com/a.jpg [2026-11-15 第4回を受けた修正] 直した。 [2026-11-30] もう1つ。",
      urls
    );
    expect(r.notes).toBe("店の販売価格。");
    expect(r.moved.map((m: { label: string; date: string }) => [m.label, m.date])).toEqual([
      ["第4回を受けた修正", "2026-11-15"],
      ["", "2026-11-30"],
      ["発掘の記録", ""],
      ["推測値", ""],
      ["画像URL", ""],
    ]);
  });
  it("keeps an image URL that is not in images.json, and free-form text", () => {
    const r = splitNotes("限定カラー。画像: https://example.com/other.jpg", urls);
    expect(r.notes).toBe("限定カラー。画像: https://example.com/other.jpg");
    expect(r.imageMissing).toEqual(["https://example.com/other.jpg"]);
  });
});
