// 流入の印（?ref=）の数え方（2026-12-03〜、claude/PM依頼_投稿ごとの流入の計測_2026-12-03.md）。
// 投稿のリンクに ?ref=<英数字とハイフン、32字まで> を付けておくと、その印で来たページの表示を1時間ごとの合計で数える。
//   キー：ref:<YYYY-MM-DDTHH>:<印>:<ページの場所>:<h|b>   値：その1時間の件数（数字の文字列）   180日で自動で消える
//   ページの場所：パスの先頭2つ（例 kingdomhearts-exhibition-2027、kingdomhearts-item、top）
//   h＝人のブラウザ、b＝リンクの下見をするボット（X・Slack・Discord などのプレビュー）
// IP・User-Agent・Cookie など、人を見分けられるものは保存しない。
// 同じ1時間・同じ印・同じ場所に同時に来ると、まれに1件少なく数える（KV の読み書きの間の競合）。投稿の効果を見るには十分な精度。
export const REF_TTL_SECONDS = 60 * 60 * 24 * 180;
export const REF_PREFIX = "ref:";

export interface RefKV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

/** ?ref= の値を確かめる。英数字とハイフンで32字まで。小文字にそろえる。正しくなければ null */
export function parseRef(v: string | null): string | null {
  if (!v || !/^[A-Za-z0-9-]{1,32}$/.test(v)) return null;
  return v.toLowerCase();
}

/** ページの場所（パスの先頭2つをハイフンでつなぐ。トップは top） */
export function refArea(path: string): string {
  const segs = path.split("/").filter(Boolean).slice(0, 2).map((s) => s.toLowerCase().replace(/\.html$/, "").replace(/[^a-z0-9-]/g, "")).filter(Boolean);
  return segs.length ? segs.join("-").slice(0, 60) : "top";
}

// リンクの下見（プレビュー）や検索エンジンのボット
const BOT_RE = /bot|crawl|spider|preview|facebookexternalhit|slack|discord|whatsapp|telegram|embedly|skype|vkshare|redditbot|headless|python|curl|wget|node-fetch|axios/i;
export const isBotAgent = (ua: string | null) => !ua || BOT_RE.test(ua);

export function refKey(ref: string, area: string, bot: boolean, now: Date): string {
  return `${REF_PREFIX}${now.toISOString().slice(0, 13)}:${ref}:${area}:${bot ? "b" : "h"}`;
}

/** キーの名前から中身を読む */
export function parseRefKey(name: string): { hour: string; ref: string; area: string; bot: boolean } | null {
  const m = /^ref:(\d{4}-\d{2}-\d{2}T\d{2}):([a-z0-9-]{1,32}):([a-z0-9-]{1,60}):([hb])$/.exec(name);
  return m ? { hour: m[1], ref: m[2], area: m[3], bot: m[4] === "b" } : null;
}

/** 数えるかどうか：GET の、正常に返した HTML のページだけ（転送・404・画像・API は数えない） */
export function shouldCountRef(request: Request, res: Response): string | null {
  if (request.method !== "GET" || res.status !== 200) return null;
  if (!(res.headers.get("Content-Type") || "").includes("text/html")) return null;
  return parseRef(new URL(request.url).searchParams.get("ref"));
}

export async function countRef(kv: RefKV | undefined, request: Request, ref: string, now = new Date()): Promise<void> {
  if (!kv) return;
  const key = refKey(ref, refArea(new URL(request.url).pathname), isBotAgent(request.headers.get("User-Agent")), now);
  try {
    const n = Number((await kv.get(key)) ?? 0) || 0;
    await kv.put(key, String(n + 1), { expirationTtl: REF_TTL_SECONDS });
  } catch {
    /* 数えられなくてもページは返す */
  }
}

// 流入の印つきで来た人の外部リンクのクリック（2026-12-03〜）。ページの JS が ?ref=（同じタブの中では sessionStorage）を
// クリックの記録に r として添え、サーバーが「印 × 行き先の種類 × 1時間」の合計を足す。
//   キー：refclick:<YYYY-MM-DDTHH>:<印>:<行き先の種類>   値：件数
export const REF_CLICK_PREFIX = "refclick:";
export function refClickKey(ref: string, kind: string, now: Date): string {
  return `${REF_CLICK_PREFIX}${now.toISOString().slice(0, 13)}:${ref}:${kind}`;
}
export async function countRefClick(kv: RefKV | undefined, ref: string, kind: string, now = new Date()): Promise<void> {
  if (!kv?.get) return;
  const key = refClickKey(ref, kind, now);
  try {
    const n = Number((await kv.get(key)) ?? 0) || 0;
    await kv.put(key, String(n + 1), { expirationTtl: REF_TTL_SECONDS });
  } catch {
    /* 数えられなくても応答は返す */
  }
}
