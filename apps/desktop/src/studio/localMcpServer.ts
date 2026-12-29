// @effect-diagnostics nodeBuiltinImport:off - a loopback transport owned and stopped by the desktop app.
import * as NodeCrypto from "node:crypto";
import * as NodeHttp from "node:http";

const toolNames = ["inspect_model", "render_view_png", "export_step"] as const;
export type LocalCadTool = (typeof toolNames)[number];
const text = (value: string) => ({ content: [{ type: "text", text: value }] });

export async function startLocalMcp(
  run: (tool: LocalCadTool, model: string, signal: AbortSignal) => Promise<unknown>,
) {
  const token = NodeCrypto.randomBytes(32).toString("hex");
  const abort = new AbortController();
  let busy = false;
  let authority = "";
  const server = NodeHttp.createServer(async (request, response) => {
    const answer = (status: number, value?: unknown) => {
      response.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      response.end(value === undefined ? undefined : JSON.stringify(value));
    };
    const supplied = Buffer.from(request.headers.authorization ?? "");
    const expected = Buffer.from(`Bearer ${token}`);
    if (supplied.length !== expected.length || !NodeCrypto.timingSafeEqual(supplied, expected))
      return answer(401);
    if (request.headers.host !== authority || request.headers.origin !== undefined)
      return answer(403);
    if (request.url !== "/mcp") return answer(404);
    if (request.method !== "POST") return answer(405);
    if (!request.headers["content-type"]?.startsWith("application/json")) return answer(415);
    let size = 0;
    const chunks: Buffer[] = [];
    try {
      for await (const chunk of request) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += bytes.length;
        if (size > 65536) return answer(413);
        chunks.push(bytes);
      }
      const message = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
      if (!message || Array.isArray(message) || message.jsonrpc !== "2.0") return answer(400);
      if (message.method === "notifications/initialized" && message.id === undefined)
        return answer(202);
      if (typeof message.id !== "string" && typeof message.id !== "number") return answer(400);
      const result = (value: unknown) =>
        answer(200, { jsonrpc: "2.0", id: message.id, result: value });
      const error = (code: number, detail: string) =>
        answer(200, { jsonrpc: "2.0", id: message.id, error: { code, message: detail } });
      if (message.method === "initialize")
        return result({
          protocolVersion: "2025-03-26",
          capabilities: { tools: {} },
          serverInfo: { name: "studio-local-cad", version: "1.0.0" },
        });
      if (message.method === "ping") return result({});
      if (message.method === "tools/list")
        return result({
          tools: toolNames.map((name) => ({
            name,
            description:
              name === "inspect_model"
                ? "Inspect an already-built Studio model. Does not execute its script."
                : name === "render_view_png"
                  ? "Render an already-built Studio model to a PNG in Studio's export folder."
                  : "Export an already-built Studio model to STEP in Studio's export folder.",
            inputSchema: {
              type: "object",
              properties: { model: { type: "string", description: "Studio model document UUID" } },
              required: ["model"],
              additionalProperties: false,
            },
          })),
        });
      if (message.method !== "tools/call") return error(-32601, "Unknown method");
      const params = message.params as
        | { name?: unknown; arguments?: { model?: unknown } }
        | undefined;
      const name = params?.name;
      const args = params?.arguments;
      if (
        !toolNames.includes(name as LocalCadTool) ||
        !args ||
        Object.keys(args).some((key) => key !== "model") ||
        typeof args.model !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(args.model)
      )
        return error(-32602, "Expected a supported tool and a model UUID");
      if (busy)
        return result({
          ...text("Studio is handling another CAD request. Try again when it finishes."),
          isError: true,
        });
      busy = true;
      try {
        return result(await run(name as LocalCadTool, args.model, abort.signal));
      } catch {
        return result({
          ...text(
            "The CAD operation failed. Check that Studio's CAD engine is running and the model is built.",
          ),
          isError: true,
        });
      } finally {
        busy = false;
      }
    } catch {
      if (!response.headersSent) answer(400);
    }
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No local MCP address");
  authority = `127.0.0.1:${address.port}`;
  return {
    endpoint: `http://${authority}/mcp`,
    token,
    async stop() {
      abort.abort();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
