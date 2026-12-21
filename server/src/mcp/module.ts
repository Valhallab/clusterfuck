import {
  createMcpHandler,
  isLegacyRequest,
  type McpRequestContext,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import type { ServerModule } from "../app.ts";
import { type RequestActor, requireActor } from "../auth/actor.ts";
import type { Guard } from "../http/api/request.ts";
import { MAX_BODY_BYTES } from "../http/base.ts";
import { buildServer } from "./server.ts";

const actorOf = (ctx: McpRequestContext): RequestActor => {
  const actor = ctx.authInfo?.extra?.actor as RequestActor | undefined;
  if (!actor) throw new Error("MCP request without an actor");
  return actor;
};

const notAllowed = () =>
  Response.json(
    {
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed: POST JSON-RPC requests only." },
      id: null,
    },
    { status: 405, headers: { Allow: "POST" } },
  );

/**
 * The MCP endpoint at /mcp, stateless: every request carries its token and gets one JSON
 * answer, nothing is kept between requests, no stream stays open (the site is behind a proxy).
 * Serves both protocol eras from one tool definition: 2026-07-28 requests through the SDK's
 * per-request handler, 2025 requests (initialize, then plain calls) through a fresh
 * stateless transport answering in JSON.
 */
export function createMcpModule(guard: Guard = requireActor): ServerModule {
  return {
    name: "mcp",
    register(app, deps) {
      const factory = (ctx: McpRequestContext) => buildServer(deps, actorOf(ctx));
      const modern = createMcpHandler(factory, {
        legacy: "reject",
        responseMode: "json",
        maxSubscriptions: 0,
        maxRequestBodySize: MAX_BODY_BYTES,
        onerror: (e) => console.error("mcp:", e.message),
        // No tool sends mid-call notifications, so the SDK's warning about JSON mode is noise.
        logger: {
          warn: (...args) => {
            if (!String(args[0]).startsWith("responseMode: 'json'")) console.warn(...args);
          },
        },
      });

      async function legacy(request: Request, actor: RequestActor) {
        const server = buildServer(deps, actor);
        const transport = new WebStandardStreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
          maxRequestBodySize: MAX_BODY_BYTES,
        });
        await server.connect(transport);
        try {
          return await transport.handleRequest(request);
        } finally {
          await server.close();
        }
      }

      app.all("/mcp", guard(deps, "read"), async (c) => {
        const request = c.req.raw;
        const actor = c.get("actor");
        if (request.method !== "POST") return notAllowed();
        if (await isLegacyRequest(request, undefined, { maxRequestBodySize: MAX_BODY_BYTES }))
          return legacy(request, actor);
        // The actor rides in authInfo.extra; the token itself is never handed to the SDK.
        return modern.fetch(request, {
          authInfo: { token: "", clientId: "", scopes: [], extra: { actor } },
        });
      });
    },
  };
}

export const mcpModule = createMcpModule();
