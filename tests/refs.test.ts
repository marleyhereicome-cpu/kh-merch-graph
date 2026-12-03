// 流入の印（?ref=）の数え方（2026-12-03、claude/PM依頼_投稿ごとの流入の計測_2026-12-03.md）
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseRef, refArea, refKey, parseRefKey, isBotAgent, shouldCountRef, countRef } from "../web-worker/refs.js";
import worker from "../web-worker/index.js";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { summarizeRefs, renderPeriod, periodLabel, summarizeClicks, summarizeUsage } from "../scripts/weekly-metrics.mjs";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { buildItemPages } from "../scripts/build-item-pages.mjs";

describe("the ref mark", () => {
  it("accepts letters, digits and hyphens up to 32 characters, lower-cased", () => {
    expect(parseRef("X-Reply-1")).toBe("x-reply-1");
    expect(parseRef("a".repeat(32))).toBe("a".repeat(32));
    for (const bad of [null, "", "a".repeat(33), "x_reply", "x reply", "x/../y", "日本"]) expect(parseRef(bad)).toBeNull();
  });
  it("names the place from the first two path parts", () => {
    expect(refArea("/kingdomhearts/exhibition-2027")).toBe("kingdomhearts-exhibition-2027");
    expect(refArea("/kingdomhearts/item/kh-x")).toBe("kingdomhearts-item");
    expect(refArea("/")).toBe("top");
  });
  it("keeps only the hour, the mark, the place and human/bot in the key", () => {
    const k = refKey("x-reply-1", "kingdomhearts-exhibition-2027", false, new Date("2026-12-06T10:42:13.000Z"));
    expect(k).toBe("ref:2026-12-06T10:x-reply-1:kingdomhearts-exhibition-2027:h");
    expect(parseRefKey(k)).toEqual({ hour: "2026-12-06T10", ref: "x-reply-1", area: "kingdomhearts-exhibition-2027", bot: false });
    expect(isBotAgent("Twitterbot/1.0")).toBe(true);
    expect(isBotAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1")).toBe(false);
  });
});

describe("counting on the site", () => {
  const html = new Response("<html></html>", { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
  it("counts only GET 200 HTML pages with a valid ref", () => {
    expect(shouldCountRef(new Request("https://merchgraph.app/kingdomhearts/?ref=x1"), html)).toBe("x1");
    expect(shouldCountRef(new Request("https://merchgraph.app/kingdomhearts/"), html)).toBeNull();
    expect(shouldCountRef(new Request("https://merchgraph.app/kingdomhearts?ref=x1"), new Response(null, { status: 301 }))).toBeNull();
    expect(shouldCountRef(new Request("https://merchgraph.app/a.json?ref=x1"), new Response("{}", { headers: { "Content-Type": "application/json" } }))).toBeNull();
  });
  it("adds one to the hourly total", async () => {
    const store = new Map<string, string>();
    const kv = { async get(k: string) { return store.get(k) ?? null; }, async put(k: string, v: string) { store.set(k, v); } };
    const req = new Request("https://merchgraph.app/kingdomhearts/exhibition-2027?ref=x-reply-1", { headers: { "User-Agent": "Mozilla/5.0 Safari" } });
    const now = new Date("2026-12-06T10:00:00Z");
    await countRef(kv, req, "x-reply-1", now);
    await countRef(kv, req, "x-reply-1", now);
    expect([...store]).toEqual([["ref:2026-12-06T10:x-reply-1:kingdomhearts-exhibition-2027:h", "2"]]);
  });
  it("the site worker counts a page view with ?ref= and nothing without it, and never stores the IP or user agent", async () => {
    const store = new Map<string, string>();
    const env = {
      ASSETS: { fetch: async () => new Response("<html>ok</html>", { status: 200, headers: { "Content-Type": "text/html" } }) },
      MG_KV: { async get(k: string) { return store.get(k) ?? null; }, async put(k: string, v: string) { store.set(k, v); }, async list() { return { keys: [], list_complete: true }; } },
      CANONICAL_HOST: "merchgraph.app",
    };
    const ua = { "User-Agent": "Mozilla/5.0 Safari", "CF-Connecting-IP": "203.0.113.7" };
    await worker.fetch(new Request("https://merchgraph.app/kingdomhearts/exhibition-2027?ref=reddit-kh-1", { headers: ua }), env as never);
    await worker.fetch(new Request("https://merchgraph.app/kingdomhearts/exhibition-2027", { headers: ua }), env as never);
    expect(store.size).toBe(1);
    const [k, v] = [...store][0];
    expect(k).toMatch(/^ref:\d{4}-\d{2}-\d{2}T\d{2}:reddit-kh-1:kingdomhearts-exhibition-2027:h$/);
    expect(v).toBe("1");
    expect(k + v).not.toContain("203.0.113.7");
    expect(k + v).not.toContain("Safari");
  });
});

describe("weekly metrics: by ref", () => {
  const rows = [
    { name: "ref:2026-12-06T10:x-reply-1:kingdomhearts-exhibition-2027:h", count: 3 },
    { name: "ref:2026-12-06T11:x-reply-1:kingdomhearts-item:h", count: 1 },
    { name: "ref:2026-12-06T10:x-reply-1:kingdomhearts-exhibition-2027:b", count: 4 },
    { name: "ref:2026-11-01T10:old:top:h", count: 9 },
  ];
  it("sums human views by ref and by ref x place, bots apart, inside the window", () => {
    const r = summarizeRefs(rows, Date.parse("2026-12-06T10:30:00Z"));
    expect(r.human).toBe(4);
    expect(r.bot).toBe(4);
    expect(r.by_ref).toEqual({ "x-reply-1": 4 });
    expect(r.by_ref_area).toEqual({ "x-reply-1 → kingdomhearts-exhibition-2027": 3, "x-reply-1 → kingdomhearts-item": 1 });
  });
  it("labels hour windows and prints the ref table", () => {
    expect(periodLabel(48)).toBe("48時間");
    expect(periodLabel(168)).toBe("7日");
    const md = renderPeriod(periodLabel(48), summarizeClicks([], 0), summarizeUsage([], 0), { ok: false, reason: "x" }, { internalSeen: false, refs: summarizeRefs(rows, 0) });
    expect(md).toContain("### 直近48時間");
    expect(md).toContain("流入の印（?ref=）別");
    expect(md).toContain("| x-reply-1 | 4 |");
  });
  it("the workflow takes an hours input for manual runs", () => {
    const y = readFileSync(".github/workflows/weekly-metrics.yml", "utf8");
    expect(y).toContain("hours:");
    expect(y).toContain('--hours "$HOURS"');
  });
});

describe("outbound links are marked for counting", () => {
  const r = buildItemPages({ write: false });
  it("item page photo credits and the no-photo source link carry data-out", () => {
    const withCredit = r.pages.find((p: { html: string }) => p.html.includes("Image: <a"));
    expect(withCredit.html).toMatch(/Image: <a [^>]*data-out="source"/);
    const noPhoto = r.pages.find((p: { html: string }) => p.html.includes('class="np-src"'));
    if (noPhoto) expect(noPhoto.html).toMatch(/class="np-src"[^>]*data-out="source"/);
  });
  it("fan-made brand pages send clicks (as 'brands')", () => {
    const brand = r.brands.find((b: { kind: string; html: string }) => b.kind === "brand" && b.html.includes('data-out="brand"'));
    expect(brand.html).toContain("navigator.sendBeacon('/api/click'");
    expect(brand.html).toContain('ip: "brands"');
  });
  it("the exhibition page sends clicks too", () => {
    const ev = r.collections.find((c: { kind: string }) => c.kind === "event");
    expect(ev.html).toContain("navigator.sendBeacon('/api/click'");
  });
});
