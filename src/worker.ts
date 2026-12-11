// Cloudflare Workers 用エントリ（Streamable HTTP）。
// src/lib・src/tools は stdio 版（src/server.ts）とそのまま共有し、
// ここでは Workers 固有の配線（KVでの利用ログ・修正提案の保存、レート制限、/health）だけを足す。
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

import { registerResolveListingTool, resolveListing } from "./tools/resolve_listing.js";
import { registerExplainProductTool } from "./tools/explain_product.js";
import { registerDiscoverTool } from "./tools/discover.js";
import { registerEstimateLandedCostTool } from "./tools/estimate_landed_cost.js";
import { registerReportCorrectionTool } from "./tools/report_correction.js";
import { registerResolveListingsBatchTool, parseMaxBatchListings } from "./tools/resolve_listings_batch.js";
import { createKvCorrectionStore } from "./lib/correction-store.kv.js";
import { clientLabel, type UsageLogEntry } from "./lib/usage-log.js";
import { buildLlmsTxt } from "./lib/llms-txt.js";
import { buildOpenApiDocument } from "./lib/openapi.js";
import { SERVER_NAME, SERVER_TITLE, SERVER_VERSION, serverInstructions } from "./lib/server-info.js";

// web/index.html など、Worker とは別ドメイン（Cloudflare Pages等）から fetch で呼ぶための最小限のCORS設定。
// 認証を持たない読み取り専用の公開APIなので Origin を絞らずすべて許可する。
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  return new Response(response.body, { status: response.status, headers });
}

// @cloudflare/workers-types を追加インストールしない代わりに、使う分だけ最小限の型を自前で書く。
interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  KH_KV: KVNamespace;
  RATE_LIMITER: RateLimiter;
  // resolve_listings_batch の1回あたりの上限件数（wrangler.toml の [vars]）。未設定なら既定値。
  MAX_BATCH_LISTINGS?: string;
}

// 利用ログの保存期間（秒）。90日を過ぎたら自動で消える。
const USAGE_LOG_TTL_SECONDS = 60 * 60 * 24 * 90;

// caller："internal"（内部用の接続先 /mcp?src=internal からの呼び出し。2026-12-03〜）、
// 登録先の印（?src=agensi など。2026-12-10〜）か null
export function callerOf(src: string | null): string | null {
  if (!src || !/^[A-Za-z0-9-]{1,32}$/.test(src)) return null;
  return src.toLowerCase();
}
function buildServer(env: Env, client: string, caller: string | null = null): McpServer {
  // 名前は Merchgraph（2026-11-12〜。以前は kh-merch-graph）。版は公式レジストリとそろえる（src/lib/server-info.ts）
  const server = new McpServer({ name: SERVER_NAME, title: SERVER_TITLE, version: SERVER_VERSION }, { instructions: serverInstructions() });

  // クライアントの大まかな名前（usage-log.ts の clientLabel）を各エントリに添える（2026-11-12〜）
  const onUsage = async (entry: UsageLogEntry) => {
    const key = `usage:${entry.at}:${crypto.randomUUID()}`;
    await env.KH_KV.put(key, JSON.stringify({ ...entry, client, ...(caller ? { caller } : {}) }), { expirationTtl: USAGE_LOG_TTL_SECONDS });
  };

  // バッチ版は数百件分のログを1つのKVキー（値はエントリの配列）にまとめて書く。
  // 1件ずつ書くと1リクエストあたりのKV書き込み上限・1日の無料枠をすぐ使い切るため。
  // scripts/weekly-report.mjs は配列の値も展開して集計する。
  const onUsageBatch = async (entries: UsageLogEntry[]) => {
    const key = `usage:${entries[0].at}:${crypto.randomUUID()}`;
    await env.KH_KV.put(key, JSON.stringify(entries.map((e) => ({ ...e, client, ...(caller ? { caller } : {}) }))), { expirationTtl: USAGE_LOG_TTL_SECONDS });
  };

  registerResolveListingTool(server, onUsage);
  registerResolveListingsBatchTool(server, onUsageBatch, parseMaxBatchListings(env.MAX_BATCH_LISTINGS));
  registerExplainProductTool(server, onUsage);
  registerDiscoverTool(server, onUsage, { forWebsite: client === "merchgraph-web" });
  registerEstimateLandedCostTool(server, onUsage);
  registerReportCorrectionTool(server, createKvCorrectionStore(env.KH_KV));

  return server;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const baseUrl = url.origin;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === "/health") {
      return new Response("ok", { status: 200 });
    }

    // 外部の死活監視・テスト用のGETエンドポイント（SPEC.md §5）。resolve_listing と同じ処理結果を
    // JSONで返す。監視botの定期アクセスで利用ログ（KV）を汚さないよう、onUsageは渡さない
    // （実際の利用者からの呼び出しは引き続き /mcp 経由でのみ集計する）。レート制限は /mcp と共有する。
    if (url.pathname === "/v1/resolve" && request.method === "GET") {
      const title = url.searchParams.get("title");
      if (!title) {
        return withCors(
          new Response(JSON.stringify({ error: "title query parameter is required" }), {
            status: 400,
            headers: { "Content-Type": "application/json; charset=utf-8" },
          })
        );
      }

      const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
      const { success } = await env.RATE_LIMITER.limit({ key: ip });
      if (!success) {
        return new Response("Too Many Requests", { status: 429 });
      }

      const description = url.searchParams.get("description") ?? undefined;
      const priceParam = url.searchParams.get("price_jpy");
      const price_jpy = priceParam !== null ? Number(priceParam) : undefined;
      const src = url.searchParams.get("src") ?? undefined;

      if (priceParam !== null && Number.isNaN(price_jpy)) {
        return withCors(
          new Response(JSON.stringify({ error: "price_jpy must be a number" }), {
            status: 400,
            headers: { "Content-Type": "application/json; charset=utf-8" },
          })
        );
      }

      const result = await resolveListing({ title, description, price_jpy, src });
      return withCors(
        new Response(JSON.stringify(result, null, 2), {
          status: 200,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        })
      );
    }

    // AIエージェントが自力でこのサーバーを見つけて使い方を理解できるようにするための静的な入口。
    if (url.pathname === "/llms.txt") {
      return withCors(
        new Response(buildLlmsTxt(baseUrl, parseMaxBatchListings(env.MAX_BATCH_LISTINGS)), {
          status: 200,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        })
      );
    }

    if (url.pathname === "/openapi.json") {
      return withCors(
        new Response(JSON.stringify(buildOpenApiDocument(baseUrl, parseMaxBatchListings(env.MAX_BATCH_LISTINGS)), null, 2), {
          status: 200,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        })
      );
    }

    if (url.pathname !== "/mcp") {
      return new Response("Not Found", { status: 404 });
    }

    // IPアドレスをキーにした簡易レート制限。KVと同様「厳密な集計」ではなく乱用防止の目安。
    const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
    const { success } = await env.RATE_LIMITER.limit({ key: ip });
    if (!success) {
      return new Response("Too Many Requests", { status: 429 });
    }

    // Workers はリクエストごとにインスタンスが使い捨てのため、サーバーもリクエストごとに作る（ステートレス）。
    // 内部用の接続先（2026-12-03〜）：司令塔・PM・自動タスクのコネクタは https://mcp.merchgraph.app/mcp?src=internal を使う。
    // 利用ログに caller: "internal" を添え、週次の集計（scripts/weekly-metrics.mjs）で外部の利用と分ける。中身の答えは同じ。
    // 登録先の印（2026-12-10〜）：?src=<英数字とハイフン、32字まで>（例 agensi・smithery）も、そのまま caller に残す。
    // 週次の集計で「呼び出し元」の行として出る（Agensi のスキルの接続先は /mcp?src=agensi）。
    const caller = callerOf(url.searchParams.get("src"));
    const server = buildServer(env, clientLabel(request.headers.get("user-agent"), request.headers.get("origin")), caller);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);

    return withCors(await transport.handleRequest(request));
  },
};
