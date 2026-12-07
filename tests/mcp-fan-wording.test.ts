// MCP のファンメイドの文面（2026-11-30、claude/PM依頼_MCPファンメイド文面の直し_2026-11-30.md）。
// - resolve_listing の注意（unofficial_item）は決まった注記だけ（「fan-made item」は1回だけ）
// - official=false の品の入手経路の説明は、公式品の言い方（Regular retail item・authorized retailer）を使わない
// 本物の MCP サーバー（src/worker.ts）に tools/call を送って確かめる。
import { describe, expect, it } from "vitest";
import worker, { type Env } from "../src/worker.js";
import { catalog } from "../src/lib/store.js";
import { isTrue } from "../src/lib/types.js";
import { buildAcquisitionInfo } from "../src/lib/acquisition.js";

const env: Env = {
  KH_KV: { async get() { return null; }, async put() {} },
  RATE_LIMITER: { async limit() { return { success: true }; } },
};
async function callTool(name: string, args: unknown) {
  const res = await worker.fetch(
    new Request("https://example.com/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }),
    env
  );
  const body = (await res.json()) as { result: { content: { text: string }[] } };
  return JSON.parse(body.result.content[0].text);
}

const NOTE = "Fan-made item. Not an official product. Merchgraph is not affiliated with the rights holders.";
const FAN_ACQ = `Sold by the fan-made brand itself (see source_url). ${NOTE}`;
const count = (text: string, word: RegExp) => (text.match(word) || []).length;
const fan = catalog.filter((s) => !isTrue(s.official));

describe("MCP wording for fan-made items", () => {
  it("resolve_listing: the unofficial_item note is the fixed sentence, with 'fan-made item' only once", async () => {
    const r = await callTool("resolve_listing", { title: "Six On Clothing Kingdom Hearts Battle Trophy Pins Set" });
    expect(r.candidates[0]).toMatchObject({ sku_id: "sixon-kh-battle-trophy-pins-set", unofficial: true });
    const flag = r.flags.find((f: { type: string }) => f.type === "unofficial_item");
    expect(flag.message_en).toBe(NOTE);
    expect(count(flag.message_en, /fan-made item/gi)).toBe(1);
    expect(r.acquisition).toEqual({ type: "retail", note_en: FAN_ACQ });
    expect(JSON.stringify(r)).not.toMatch(/authorized|Regular retail/);
  });

  it("explain_product: a fan-made item's answer never says authorized or Regular retail", async () => {
    const r = await callTool("explain_product", { sku_id: "sixon-kh-battle-trophy-pins-set" });
    expect(r.official).toBe(false);
    expect(r.acquisition_type).toBe("retail");
    // 入手経路の説明も返す（resolve_listing と同じ文。2026-11-30〜）
    expect(r.acquisition).toEqual({ type: "retail", note_en: FAN_ACQ });
    expect(JSON.stringify(r)).not.toMatch(/authorized|Regular retail/);
  });

  it("every fan-made row gets the fan-made acquisition note; the type value is unchanged", () => {
    // 2026-12-07：Sugoi Collection の115行を取り下げたので、ファンメイドの行は58行になった
    expect(fan.length).toBeGreaterThan(50);
    for (const s of fan) {
      const a = buildAcquisitionInfo(s, catalog)!;
      expect(a.type).toBe(s.acquisition_type);
      expect(a.note_en.startsWith(FAN_ACQ)).toBe(true);
      expect(a.note_en).not.toMatch(/authorized|Regular retail/);
      expect(count(a.note_en, /fan-made item/gi)).toBe(1);
    }
  });

  it("explain_product returns the official wording for official items", async () => {
    const official = catalog.find((s) => isTrue(s.official) && s.acquisition_type === "retail")!;
    const r = await callTool("explain_product", { sku_id: official.sku_id });
    expect(r.acquisition).toEqual({ type: "retail", note_en: "Regular retail item, sold directly by the maker or an authorized retailer." });
  });

  it("official rows keep their wording", () => {
    const official = catalog.find((s) => isTrue(s.official) && s.acquisition_type === "retail")!;
    expect(buildAcquisitionInfo(official)!.note_en).toBe("Regular retail item, sold directly by the maker or an authorized retailer.");
  });
});
