// 入手先の表示名を data/channels.csv の label_en から読む（2026-12-09、claude/PM依頼_入手先の表示名_2026-12-08.md）
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { loadCsv } from "../scripts/lib/csv.mjs";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { buildItemPages, CHANNEL_LABEL } from "../scripts/build-item-pages.mjs";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { buildIpPages } from "../scripts/build-ip-pages.mjs";

const rows = loadCsv("data", "channels.csv").records as Record<string, string>[];
const WITHDRAWN = new Set(["sugoi_collection"]); // 取り下げた店（再掲載のときに表示名を戻す）

describe("data/channels.csv", () => {
  it("every shop has a display name (except a withdrawn one)", () => {
    expect(Object.keys(rows[0])).toContain("label_en");
    for (const r of rows) if (!WITHDRAWN.has(r.channel_name)) expect(r.label_en, r.channel_name).not.toBe("");
    for (const id of WITHDRAWN) expect(rows.find((r) => r.channel_name === id)?.label_en).toBe("");
  });
  it("names follow the shops' own spelling for the examples in the request", () => {
    const L = Object.fromEntries(rows.map((r) => [r.channel_name, r.label_en]));
    expect(L).toMatchObject({ loft: "Loft", familymart: "FamilyMart", shimamura: "Shimamura", uniqlo: "UNIQLO", spirit_jersey: "Spirit Jersey", loga: "LOGA", game_center: "Game centers (prize)", crunchyroll_store: "Crunchyroll Store", movic: "Movic", cospa: "COSPA", funko: "Funko" });
    expect(CHANNEL_LABEL.loft).toBe("Loft");
  });
});

describe("pages", () => {
  const r = buildItemPages({ write: false });
  const found = (html: string) => (/Typically found at: ([^<]*)</.exec(html) || [])[1];
  it("item pages never show an internal channel ID in 'Typically found at'", () => {
    const ids = new Set(rows.filter((x) => x.label_en && x.label_en !== x.channel_name).map((x) => x.channel_name));
    let checked = 0;
    for (const p of r.pages as { html: string }[]) {
      const line = found(p.html);
      if (!line) continue;
      checked++;
      for (const part of line.split(" · ")) expect(ids.has(part.trim()), `${part} in: ${line}`).toBe(false);
    }
    expect(checked).toBeGreaterThan(100);
    const tote = (r.pages as { sku: string; html: string }[]).find((p) => p.sku === "loft-kh-2026-tote-walking");
    expect(found(tote!.html)).toMatch(/^Loft · /);
  });
  it("the KH catalog page gets its names from channels.csv and says nothing about the withdrawn shop", () => {
    const kh = (buildIpPages({ write: false }).pages as { ip: string; file: string; html: string }[]).find((p) => p.ip === "kingdom-hearts" && p.file.endsWith("index.html"))!.html;
    expect(kh).toContain('"loft":"Loft"');
    expect(kh.toLowerCase()).not.toContain("sugoi");
    expect(readFileSync("templates/ip/index.html", "utf8")).not.toMatch(/sugoi/i);
  });
});
