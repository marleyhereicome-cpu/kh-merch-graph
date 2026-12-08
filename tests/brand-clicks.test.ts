// ファンブランド別のクリックと閲覧（2026-12-07、claude/PM依頼_週次の数字をProjectsへとブランド別クリック_2026-12-07.md）
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { brandTargets, summarizeBrands, renderBrands, summarizeClicks, renderPeriod, summarizeUsage, callerGroup } from "../scripts/weekly-metrics.mjs";

const targets = brandTargets();
const sixon = targets.find((t: { slug: string }) => t.slug === "six-on-clothing");
const names = [
  "click:2026-12-05T10:00:00.000Z:brand:kingdom-hearts:www.sixonclothing.com:a1",
  "click:2026-12-06T10:00:00.000Z:brand:brands:sixonclothing.com:a2",
  "click:2026-12-06T11:00:00.000Z:source:kingdom-hearts:www.sixonclothing.com:a3",
  "click:2026-12-06T12:00:00.000Z:brand:kingdom-hearts:monkastudios.com:a4",
  "click:2026-11-20T10:00:00.000Z:brand:kingdom-hearts:sixonclothing.com:a5", // 期間の外
  "click:2026-12-06T13:00:00.000Z:source:kingdom-hearts:store.jp.square-enix.com:a6",
];
const from = Date.parse("2026-12-01T00:00:00Z");
const to = Date.parse("2027-01-01T00:00:00Z");

describe("fan brands from the catalog", () => {
  it("finds Six On Clothing with its shop host, brand page and item pages; withdrawn items are left out", () => {
    expect(sixon.hosts).toContain("sixonclothing.com");
    expect([...sixon.paths]).toContain("/brands/six-on-clothing");
    expect([...sixon.paths].some((p: string) => p.startsWith("/kingdomhearts/item/sixon-"))).toBe(true);
    const all = targets.flatMap((t: { paths: Set<string> }) => [...t.paths]);
    expect(all).not.toContain("/kingdomhearts/item/sugoi-kh-kh-cyber-siglism-shorts");
  });
});

describe("monthly brand numbers", () => {
  const pv = { ok: true, groups: [{ path: "/brands/six-on-clothing", count: 5 }, { path: "/kingdomhearts/item/sixon-kh-battle-trophy-pins-set/", count: 2 }, { path: "/kingdomhearts/", count: 50 }] };
  it("counts clicks to the brand's shop (any link kind) and page views of its pages, inside the dates", () => {
    const rows = summarizeBrands(targets, names, from, to, pv);
    const r = rows.find((x: { slug: string }) => x.slug === "six-on-clothing");
    expect(r.clicks).toBe(3);
    expect(r.clicks_brand).toBe(2);
    expect(r.views).toBe(7);
    expect(rows.find((x: { slug: string }) => x.slug === "monka-studios").clicks).toBe(1);
  });
  it("prints totals only, says when views can't be had, and warns about the fixes made mid-month", () => {
    const rows = summarizeBrands(targets, names, from, to, { ok: false, reason: "テストの理由" });
    const md = renderBrands(rows, "2026-12-01", "2026-12-31", { ok: false, reason: "テストの理由" }, "six-on-clothing");
    expect(md).toContain("### ファンブランド別（2026-12-01〜2026-12-31、UTC）");
    expect(md).toMatch(/\| Six On Clothing（sixonclothing\.com） \| 3 \| 2 \| 取れない \|/);
    expect(md).toContain("取れない」理由：テストの理由");
    expect(md).toContain("PR #166");
    expect(md).not.toContain("Monka");
    // 1月以降の範囲には注意書きは出ない
    expect(renderBrands(rows, "2027-01-01", "2027-01-31", { ok: true, groups: [] })).not.toContain("PR #166");
    expect(md).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
  });
});

describe("weekly numbers", () => {
  it("split fan brand shop clicks by destination host", () => {
    const c = summarizeClicks(names, from);
    expect(c.by_brand_domain).toEqual({ "sixonclothing.com": 2, "monkastudios.com": 1 });
    const md = renderPeriod(7, c, summarizeUsage([], 0), { ok: false, reason: "x" }, { internalSeen: true });
    expect(md).toContain("ファンブランドの店（行き先のホスト名）");
  });
  it("counts agent2tool-verify as a crawler", () => {
    expect(callerGroup({ client: "agent2tool-verify" })).toBe("crawler");
  });
  it("the workflow takes from / to / brand", () => {
    const y = readFileSync(".github/workflows/weekly-metrics.yml", "utf8");
    for (const k of ["from:", "to:", "brand:", '--from "$FROM"']) expect(y).toContain(k);
  });
});
