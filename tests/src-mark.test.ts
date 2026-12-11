// 登録先の印（?src=agensi など、2026-12-10、claude/PM依頼_Node.jsの修正版とAgensiの印_2026-12-10.md）
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import worker, { callerOf, type Env } from "../src/worker.js";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { callerGroup, groupLabel, summarizeUsage, summarizeClicks, renderPeriod } from "../scripts/weekly-metrics.mjs";

async function callWith(url: string, ua = "claude-user") {
  const puts: string[] = [];
  const waits: Promise<unknown>[] = [];
  const env: Env = { KH_KV: { async get() { return null; }, async put(_k: string, v: string) { puts.push(v); } }, RATE_LIMITER: { async limit() { return { success: true }; } } };
  const ctx = { waitUntil: (p: Promise<unknown>) => waits.push(p), passThroughOnException() {} };
  await worker.fetch(
    new Request(url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "User-Agent": ua }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "explain_product", arguments: { sku_id: "kh-artmuseum-tradingcards-2026" } } }) }),
    env,
    // @ts-expect-error -- テスト用の最小の ExecutionContext
    ctx
  );
  await Promise.all(waits);
  return puts.map((v) => JSON.parse(v));
}

describe("the src mark on the MCP endpoint", () => {
  it("keeps letters, digits and hyphens up to 32, lower-cased; ignores anything else", () => {
    expect(callerOf("agensi")).toBe("agensi");
    expect(callerOf("Smithery")).toBe("smithery");
    expect(callerOf("internal")).toBe("internal");
    for (const bad of [null, "", "a".repeat(33), "a b", "x_y", "<script>"]) expect(callerOf(bad)).toBeNull();
  });
  it("logs caller=agensi for /mcp?src=agensi and nothing for /mcp", async () => {
    expect((await callWith("https://example.com/mcp?src=agensi"))[0].caller).toBe("agensi");
    expect((await callWith("https://example.com/mcp"))[0].caller).toBeUndefined();
  });
});

describe("weekly metrics: a row per src mark", () => {
  const at = "2026-12-10T00:00:00.000Z";
  const entries = [
    { tool: "explain_product", client: "claude-user", caller: "agensi", at },
    { tool: "resolve_listing", client: "claude-user", caller: "smithery", at },
    { tool: "explain_product", client: "claude-user", caller: "internal", at },
    { tool: "explain_product", client: "claude-user", at },
    { tool: "resolve_listing", client: "kitscout-livecheck", caller: "agensi", at },
    { tool: "explain_product", client: "merchgraph-web", at },
  ];
  it("keeps internal / external / crawler / web as before and adds src rows", () => {
    expect(entries.map(callerGroup)).toEqual(["src:agensi", "src:smithery", "internal", "external", "crawler", "web"]);
    expect(groupLabel("src:agensi")).toBe("Agensi（src=agensi）");
    expect(groupLabel("src:smithery")).toBe("smithery（src=smithery）");
  });
  it("prints the Agensi row in the caller table", () => {
    const md = renderPeriod("7日", summarizeClicks([], 0), summarizeUsage(entries, 0), { ok: false, reason: "x" }, { internalSeen: true });
    expect(md).toContain("| Agensi（src=agensi） | 1 |");
    expect(md).toContain("| smithery（src=smithery） | 1 |");
    expect(md).toContain("| 外部 | 1 |");
    expect(md).toContain("| 内部 | 1 |");
  });
});

describe("the Agensi skill", () => {
  it("points at /mcp?src=agensi", () => {
    expect(readFileSync("integrations/agensi/merchgraph/SKILL.md", "utf8")).toContain("https://mcp.merchgraph.app/mcp?src=agensi");
  });
});
