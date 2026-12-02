// 入手経路などの説明文に、作品によらず KH の社名・作品名を出さない（2026-12-02、
// claude/PM依頼_入手経路の説明文から作品固有の社名を外す_2026-12-01.md）。
import { describe, expect, it } from "vitest";
import worker, { type Env } from "../src/worker.js";
import { catalog, channels } from "../src/lib/store.js";
import { buildAcquisitionInfo, buildAvailabilityInfo, buildShippingInfo } from "../src/lib/acquisition.js";
import { detectOutOfScope } from "../src/lib/out-of-scope.js";

const KH_WORDS = /Square Enix|Disney|Kingdom Hearts/i;
const JP_COLLAB = "A Japanese brand collaboration product, sold by the partner brand rather than by the series' rights holders.";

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

describe("acquisition notes name no series-specific company", () => {
  const others = ["one-piece", "kimetsu-no-yaiba", "dragon-ball"];

  it("jp_collab rows of One Piece, Demon Slayer and Dragon Ball never say Square Enix or Disney", () => {
    const rows = catalog.filter((s) => others.includes(s.ip) && s.acquisition_type === "jp_collab");
    expect(rows.filter((s) => s.ip === "one-piece").length).toBeGreaterThan(0);
    expect(rows.filter((s) => s.ip === "kimetsu-no-yaiba").length).toBeGreaterThan(0);
    // ドラゴンボールにはまだ jp_collab の行が無いので、ドラゴンボールの品として作った行でも確かめる
    const db = catalog.find((s) => s.ip === "dragon-ball" && s.official !== "false")!;
    rows.push({ ...db, acquisition_type: "jp_collab" });
    for (const s of rows) {
      const a = buildAcquisitionInfo(s, catalog)!;
      expect(a.note_en, s.sku_id).not.toMatch(/Square Enix|Disney/);
      expect(a.note_en.startsWith(JP_COLLAB)).toBe(true);
    }
  });

  it("no acquisition type, shipping or availability note for the other series mentions KH's companies or title", () => {
    for (const s of catalog.filter((x) => others.includes(x.ip))) {
      for (const n of [buildAcquisitionInfo(s, catalog)?.note_en, buildShippingInfo(s, channels)?.note_en, buildAvailabilityInfo(s)?.note_en]) {
        if (n) expect(n, s.sku_id).not.toMatch(KH_WORDS);
      }
    }
  });

  it("explain_product returns the neutral jp_collab note (One Piece and Demon Slayer examples)", async () => {
    for (const sku of ["shimamura-op-choppers-bag-2026", "uniqlo-kny-ut-zenitsu-2025"]) {
      const r = await explain(sku);
      expect(r.acquisition.type).toBe("jp_collab");
      expect(r.acquisition.note_en.startsWith(JP_COLLAB)).toBe(true);
      expect(JSON.stringify(r.acquisition)).not.toMatch(/Square Enix|Disney/);
    }
  });

  it("the other-franchise caution does not say 'not Kingdom Hearts'", () => {
    const m = detectOutOfScope("ポケモン ピカチュウ ぬいぐるみ", [], [{ keyword: "ポケモン" } as never]);
    expect(m[0].message_en).toBe("This listing mentions another franchise that this catalog does not cover.");
    expect(m[0].message_en).not.toMatch(KH_WORDS);
  });
});
