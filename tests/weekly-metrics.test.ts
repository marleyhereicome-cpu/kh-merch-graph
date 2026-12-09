// 週次の数字（2026-12-03、claude/PM依頼_計測の直し_2026-12-03.md）
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { callerGroup, summarizeClicks, summarizeUsage, expandUsage, renderPeriod, seriesPaths, seriesOfPath } from "../scripts/weekly-metrics.mjs";
import worker, { type Env } from "../src/worker.js";
import { CLICK_KINDS } from "../web-worker/clicks.js";

const NOW = Date.parse("2026-12-03T00:00:00.000Z");
const DAY = 86400000;

describe("click summary", () => {
  const names = [
    "click:2026-12-02T10:00:00.000Z:source:kingdom-hearts:www.square-enix.co.jp:a1",
    "click:2026-12-01T10:00:00.000Z:brand:kingdom-hearts:sugoi.example:a2",
    "click:2026-12-01T11:00:00.000Z:market:one-piece:jp.mercari.com:a3",
    "click:2026-11-10T10:00:00.000Z:shop:dragon-ball:example.com:a4", // 7日より前
    "garbage",
  ];
  it("counts by kind and series inside the window only", () => {
    const s = summarizeClicks(names, NOW - 7 * DAY);
    expect(s.total).toBe(3);
    expect(s.by_kind).toEqual({ source: 1, market: 1, proxy: 0, shop: 0, brand: 1 });
    expect(s.by_series).toEqual({ "kingdom-hearts": 2, "one-piece": 1 });
    expect(summarizeClicks(names, NOW - 30 * DAY).total).toBe(4);
  });
  it("the site accepts the brand kind", () => {
    expect(CLICK_KINDS).toContain("brand");
  });
});

describe("MCP usage summary", () => {
  const at = "2026-12-02T00:00:00.000Z";
  const entries = expandUsage([
    JSON.stringify({ tool: "resolve_listing", client: "claude-user", at }),
    JSON.stringify({ tool: "explain_product", client: "claude-user", caller: "internal", at }),
    JSON.stringify([{ tool: "resolve_listing", client: "mcpbeat", at }, { tool: "discover", client: "merchgraph-web", at }]),
    JSON.stringify({ tool: "discover", client: "x", at: "2026-10-01T00:00:00.000Z" }),
    "{broken",
    null,
  ]);
  it("counts monitors and directory checkers seen in the first run as crawlers, generic clients as external", () => {
    for (const c of ["mcpbeat", "kitscout-livecheck", "agent-index", "agent-index-probe", "mcp-ad-measurement", "merchgraph-probe"]) expect(callerGroup({ client: c }), c).toBe("crawler");
    for (const c of ["claude-user", "curl", "node", "python-httpx2"]) expect(callerGroup({ client: c }), c).toBe("external");
  });
  it("counts names with verify or directory as crawlers (2026-12-09)", () => {
    for (const c of ["storkmcpdirectory", "agent2tool-verify", "SomeDirectoryBot", "MCP-Directory-Check"]) expect(callerGroup({ client: c }), c).toBe("crawler");
    for (const c of ["claude-user"]) expect(callerGroup({ client: c }), c).toBe("external");
    expect(callerGroup({ client: "merchgraph-web" })).toBe("web");
  });
  it("splits callers into external / internal / crawler / web", () => {
    expect(entries.map(callerGroup)).toEqual(["external", "internal", "crawler", "web", "external"]);
    const s = summarizeUsage(entries, NOW - 7 * DAY);
    expect(s.total).toBe(4);
    expect(s.by_group).toEqual({ external: 1, internal: 1, crawler: 1, web: 1 });
    expect(s.by_tool).toEqual({ resolve_listing: 2, explain_product: 1, discover: 1 });
  });
  it("merges internal and external as 区別なし until the internal URL has been used, and prints totals only", () => {
    const usage = summarizeUsage(entries.filter((e: { caller?: string }) => e.caller !== "internal"), NOW - 7 * DAY);
    const clicks = summarizeClicks([], NOW - 7 * DAY);
    const md = renderPeriod(7, clicks, usage, { ok: false, reason: "テスト" }, { internalSeen: false });
    expect(md).toContain("外部・内部（区別なし）");
    expect(md).toContain("サイトの訪問：取れない");
    expect(md).not.toMatch(/\d+\.\d+\.\d+\.\d+/); // IP のようなものは出ない
    const md2 = renderPeriod(7, clicks, summarizeUsage(entries, NOW - 7 * DAY), { ok: true, total: 5, by_series: { "kingdom-hearts": 5 } }, { internalSeen: true });
    expect(md2).toContain("| 内部 | 1 |");
    expect(md2).toContain("人のページビュー");
  });
});

describe("page paths to series", () => {
  it("maps a series page and its item pages to the series", () => {
    const paths = seriesPaths();
    expect(seriesOfPath("/kingdomhearts/", paths)).toBe("kingdom-hearts");
    expect(seriesOfPath("/", paths)).toBe("(トップ)");
    expect(seriesOfPath("/brands/sugoi", paths)).toBe("(ブランドのページ)");
  });
});

describe("internal caller marker (?src=internal)", () => {
  async function call(url: string) {
    const puts: string[] = [];
    const waits: Promise<unknown>[] = [];
    const env: Env = {
      KH_KV: { async get() { return null; }, async put(_k: string, v: string) { puts.push(v); } },
      RATE_LIMITER: { async limit() { return { success: true }; } },
    };
    const ctx = { waitUntil: (p: Promise<unknown>) => waits.push(p), passThroughOnException() {} };
    await worker.fetch(
      new Request(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "User-Agent": "claude-user" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "explain_product", arguments: { sku_id: "kh-artmuseum-tradingcards-2026" } } }),
      }),
      env,
      // @ts-expect-error -- テスト用の最小の ExecutionContext
      ctx
    );
    await Promise.all(waits);
    return puts.map((v) => JSON.parse(v));
  }
  it("records caller=internal only for ?src=internal", async () => {
    const internal = await call("https://example.com/mcp?src=internal");
    expect(internal.length).toBeGreaterThan(0);
    expect(internal[0].caller).toBe("internal");
    const external = await call("https://example.com/mcp");
    expect(external[0].caller).toBeUndefined();
  });
});

describe("workflow", () => {
  it("runs Sundays 07:00 UTC (moved from Monday 2026-12-09) and by hand, and can write issues", () => {
    const y = readFileSync(".github/workflows/weekly-metrics.yml", "utf8");
    expect(y).toContain('cron: "0 7 * * 0"');
    expect(y).toContain("workflow_dispatch");
    expect(y).toContain("issues: write");
  });
});
