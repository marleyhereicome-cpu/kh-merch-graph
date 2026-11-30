// 写真のない商品の代わりの表示とファンメイドの注記（2026-11-30、claude/PR138の判断を受けた直し_依頼_2026-11-30.md）。
import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- JS のビルドスクリプト（型定義なし）
import { NO_PHOTO_CLIENT_JS, NO_PHOTO_KINDS, NO_PHOTO_TEXT, noPhotoHtml, noPhotoKind } from "../scripts/lib/no-photo.mjs";
// @ts-expect-error -- JS のビルドスクリプト（型定義なし）
import { buildItemPages } from "../scripts/build-item-pages.mjs";
// @ts-expect-error -- JS のビルドスクリプト（型定義なし）
import { FAN_MADE_NOTE_EN, FAN_MADE_NOTE_JA } from "../scripts/lib/fan-note.mjs";
import { catalog } from "../src/lib/store.js";
import { isTrue } from "../src/lib/types.js";
import { buildAcquisitionInfo, FAN_MADE_NOTE_EN as MCP_FAN_NOTE } from "../src/lib/acquisition.js";

type Page = { sku: string; html: string };
const { pages } = buildItemPages({ write: false }) as { pages: Page[] };
const kh = JSON.parse(readFileSync("web/kingdomhearts/images.json", "utf8")) as Record<string, string>;
const noPhotoSkus = Object.entries(kh).filter(([, v]) => /no-photo\.svg$/.test(v)).map(([k]) => k);

const TITLES = {
  photoshoot: ["On a Photoshoot!", "ただいま撮影中！"],
  mission: ["Out on a Mission", "ただいま冒険に出ています"],
  box: ["Still in the Box", "まだ箱の中です"],
  shy: ["Camera-Shy", "ちょっと照れ屋みたい"],
} as const;

describe("the playful no-photo placeholder", () => {
  it("has the four agreed lines in English and Japanese, and a factual alt text", () => {
    expect(NO_PHOTO_KINDS).toEqual(["photoshoot", "mission", "box", "shy"]);
    for (const [k, [en, ja]] of Object.entries(TITLES)) {
      expect(NO_PHOTO_TEXT.en[k]).toBe(en);
      expect(NO_PHOTO_TEXT.ja[k]).toBe(ja);
    }
    expect(NO_PHOTO_TEXT.en.alt).toBe("No product photo yet");
    expect(NO_PHOTO_TEXT.ja.alt).toBe("商品写真はまだありません");
    expect(NO_PHOTO_TEXT.en.note).toBe("This item is real — we just don't have a photo we can show yet. The details below come from the linked source.");
    expect(NO_PHOTO_TEXT.ja.note).toBe("品は実在します。お見せできる写真がまだ無いだけです。下の情報は、リンク先の出典にもとづいています。");
    expect(NO_PHOTO_TEXT.en.source).toBe("See the source ›");
    expect(NO_PHOTO_TEXT.ja.source).toBe("出典を見る ›");
  });

  it("picks the same line for the same sku_id every time, in both languages, on the server and in the browser", () => {
    // ブラウザ用に差し込む関数（NO_PHOTO_CLIENT_JS）を実際に動かして、サーバー側と同じ結果になることを確かめる
    const client = new Function(`${NO_PHOTO_CLIENT_JS}; return { noPhotoKind, noPhotoHtml };`)() as { noPhotoKind: (s: string) => string; noPhotoHtml: (s: string, l: string, o?: object) => string };
    const seen = new Set<string>();
    for (const s of catalog) {
      const k = noPhotoKind(s.sku_id);
      expect(noPhotoKind(s.sku_id)).toBe(k);
      expect(client.noPhotoKind(s.sku_id)).toBe(k);
      seen.add(k);
    }
    expect([...seen].sort()).toEqual([...NO_PHOTO_KINDS].sort()); // 4種類とも使われる
    // 言語を変えても同じ種類（見出しの文言だけが変わる）
    const sku = catalog[0].sku_id;
    const k = noPhotoKind(sku) as keyof typeof TITLES;
    expect(noPhotoHtml(sku, "en")).toContain(`np-${k}`);
    expect(noPhotoHtml(sku, "ja")).toContain(`np-${k}`);
    expect(noPhotoHtml(sku, "en")).toContain(TITLES[k][0]);
    expect(noPhotoHtml(sku, "ja")).toContain(TITLES[k][1]);
    expect(client.noPhotoHtml(sku, "ja")).toBe(noPhotoHtml(sku, "ja"));
    // 固定の例（関数を変えると、同じ品の言い回しが変わってしまうので止める）
    expect(["kh3-ps4-standard-jp", "ichiban-kuji-kh-2018-a", "sixon-kh-battle-trophy-pins-set"].map(noPhotoKind)).toMatchSnapshot();
  });

  it("small places show only the icon and the line; full places add the note and the source link", () => {
    const small = noPhotoHtml("x-1", "en");
    expect(small).toMatch(/^<div class="nophoto np-[a-z]+"><img class="np-icon" src="\/no-photo\/[a-z]+\.svg" alt="No product photo yet"[^>]*><span class="np-title">[^<]+<\/span><\/div>$/);
    expect(small).not.toContain("np-note");
    const full = noPhotoHtml("x-1", "en", { full: true, sourceUrl: "https://example.com/p" });
    expect(full).toContain('<p class="np-note">');
    expect(full).toContain('<a class="np-src" href="https://example.com/p" target="_blank" rel="noopener nofollow">See the source ›</a>');
    expect(noPhotoHtml("x-1", "en", { full: true, sourceUrl: "javascript:alert(1)" })).not.toContain("np-src");
  });

  it("the icons are small, self-made line drawings that read on light and dark backgrounds", () => {
    for (const k of NO_PHOTO_KINDS) {
      const f = `web/no-photo/${k}.svg`;
      const svg = readFileSync(f, "utf8");
      expect(statSync(f).size).toBeLessThan(4000);
      expect(svg).toContain('aria-label="No product photo yet"');
      expect(svg).toContain('<circle cx="60" cy="60" r="56" fill="#FBF7EF"'); // 自分の明るい丸の地を持つので、暗い背景でも読める
      expect(svg).not.toMatch(/<image|<text|href=|url\(/); // 外部の画像・文字・参照なし
    }
    expect(readFileSync("web/no-photo.svg", "utf8")).toContain("全作品共通・自前の線画");
  });

  it("the official KH emblem is gone everywhere", () => {
    expect(existsSync("web/kh-fallback-logo.png")).toBe(false);
    expect(existsSync("ip-config/kingdom-hearts/page.json")).toBe(false);
    expect(JSON.stringify(kh)).not.toContain("kh-fallback-logo");
    expect(noPhotoSkus.length).toBeGreaterThanOrEqual(16);
    expect(readFileSync("CLAUDE.md", "utf8")).toContain("https://raw.githubusercontent.com/marleyhereicome-cpu/kh-merch-graph/main/web/no-photo.svg");
    for (const dir of ["kingdomhearts", "demon-slayer", "one-piece", "dragon-ball"]) {
      const html = readFileSync(`web/${dir}/index.html`, "utf8");
      expect(html).not.toContain("kh-fallback-logo.png"); // 旧い紋章のURLが入っていた images.json の行を「写真なし」と見分ける正規表現（kh-fallback-logo\.png）だけは残る
      expect(html).toContain("function noPhotoHtml(");
      expect(html).toContain("function noPhotoSwap(img)");
    }
  });

  it("item pages without a photo show the full placeholder, with no image credit, no image in JSON-LD and no og:image", () => {
    for (const sku of noPhotoSkus) {
      const p = pages.find((x) => x.sku === sku);
      if (!p) continue;
      const k = noPhotoKind(sku) as keyof typeof TITLES;
      expect(p.html).toContain(`<div class="photo np-wrap" id="nophoto"><div class="nophoto np-${k}">`);
      expect(p.html).toContain(`<span class="np-title">${TITLES[k][0]}</span>`);
      expect(p.html).toContain('alt="No product photo yet"');
      expect(p.html).toContain('class="np-src"');
      expect(p.html).not.toContain('id="credit"');
      expect(p.html).not.toContain("og:image");
      const ld = JSON.parse(p.html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1].replace(/\\u003c/g, "<"));
      expect(JSON.stringify(ld)).not.toMatch(/"image"|no-photo/);
    }
  });

  it("item pages with a photo keep a hidden placeholder for when the photo fails to load", () => {
    const p = pages.find((x) => x.html.includes('<div class="photo"><img'))!;
    expect(p.html).toContain(`<div class="photo np-wrap" id="nophoto" hidden><div class="nophoto np-${noPhotoKind(p.sku)}">`);
    expect(p.html).toContain("document.getElementById('nophoto').hidden=false;");
  });
});

describe("the fan-made note names no rights holder", () => {
  const EN = "Fan-made item. Not an official product. Merchgraph is not affiliated with the rights holders.";
  const JA = "ファンメイドの品です。公式商品ではありません。Merchgraph は権利者と提携していません。";
  it("is the same sentence on the site and in the MCP", () => {
    expect(FAN_MADE_NOTE_EN).toBe(EN);
    expect(FAN_MADE_NOTE_JA).toBe(JA);
    expect(MCP_FAN_NOTE).toBe(EN);
    const fan = catalog.find((s) => !isTrue(s.official))!;
    expect(buildAcquisitionInfo(fan)?.note_en).toContain(EN);
    expect(readFileSync("src/tools/resolve_listing.ts", "utf8")).toContain("message_en: `The top match is a fan-made item in this catalog. ${FAN_MADE_NOTE_EN}`");
  });
  it("appears on fan-made item pages and series pages, and 'not licensed by' appears nowhere", () => {
    const fanIds = new Set(catalog.filter((s) => !isTrue(s.official)).map((s) => s.sku_id));
    for (const p of pages) {
      expect(p.html).not.toContain("not licensed by");
      if (fanIds.has(p.sku)) expect(p.html).toContain(EN);
    }
    for (const dir of ["kingdomhearts", "demon-slayer", "one-piece", "dragon-ball"]) {
      for (const f of ["index.html", "check.html"]) {
        const html = readFileSync(`web/${dir}/${f}`, "utf8");
        expect(html).not.toMatch(/not licensed by|ライセンスを受けていない|のライセンス品ではありません/);
        expect(html).toContain(EN);
        expect(html).toContain(JA);
      }
    }
  });
});
