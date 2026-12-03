// 仕分け（scripts/triage.py）が止める画像の配信元（2026-12-03、jumpichiban の店の画像を足した）
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- JS のスクリプト（型定義なし）
import { parseCsv, formatCsv } from "../scripts/lib/csv.mjs";

describe("triage: blocked image hosts", () => {
  it("blocks the jumpichiban shop's Shopify images by path, but not other Shopify shops", () => {
    const head = (parseCsv(readFileSync("data/catalog.csv", "utf8")) as string[][])[0];
    const row = (sku: string, img: string) => head.map((c) => (c === "sku_id" ? sku : c === "ip" ? "kingdom-hearts" : c === "name_ja" ? `テスト ${sku}` : c === "notes" ? `画像: ${img}` : ""));
    const dir = mkdtempSync(join(tmpdir(), "triage-"));
    const batch = join(dir, "batch.csv");
    const out = join(dir, "out.json");
    writeFileSync(batch, formatCsv([head, row("t-jumpichiban", "https://cdn.shopify.com/s/files/1/0657/6164/0702/files/a.jpg?v=1"), row("t-other-shop", "https://cdn.shopify.com/s/files/1/0123/4567/8901/files/b.jpg"), row("t-gamer", "https://image.gamer.ne.jp/x.jpg")]));
    execFileSync("python3", ["-I", "scripts/triage.py", batch, "--json", out], { encoding: "utf8" });
    const rows = JSON.parse(readFileSync(out, "utf8")).rows as { sku_id: string; reasons: { kind: string; text: string }[] }[];
    const blockedByImage = (sku: string) => rows.find((r) => r.sku_id === sku)!.reasons.some((x) => x.text.includes("画像の配信元"));
    expect(blockedByImage("t-jumpichiban")).toBe(true);
    expect(blockedByImage("t-other-shop")).toBe(false);
    expect(blockedByImage("t-gamer")).toBe(true);
  });
});
