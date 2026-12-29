// @effect-diagnostics nodeBuiltinImport:off - raw HTTP verifies Host headers without client rewriting.
import * as NodeHttp from "node:http";
import { describe, expect, it } from "vite-plus/test";
import { startLocalMcp } from "./localMcpServer.js";

function request(
  url: string,
  options: { method?: string; headers?: Record<string, string>; body?: string } = {},
) {
  return new Promise<{
    status: number;
    json: () => Promise<{
      result: {
        capabilities: unknown;
        tools: Array<{ name: string }>;
        content: Array<{ text: string }>;
      };
      error: { code: number };
    }>;
  }>((resolve, reject) => {
    const req = NodeHttp.request(url, options, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () =>
        resolve({ status: res.statusCode ?? 0, json: async () => JSON.parse(body) }),
      );
    });
    req.on("error", reject);
    req.end(options.body);
  });
}

describe("local CAD MCP", () => {
  it("authenticates, rejects browser origins and arbitrary execution, then dispatches only built-model tools", async () => {
    const calls: string[] = [];
    const server = await startLocalMcp(async (tool, model) => {
      calls.push(`${tool}:${model}`);
      return { content: [{ type: "text", text: "model result" }] };
    });
    const model = "12345678-1234-1234-1234-123456789abc";
    const call = (method: string, params: unknown = {}, extra: Record<string, string> = {}) =>
      request(server.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${server.token}`,
          ...extra,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
    try {
      expect(new URL(server.endpoint).hostname).toBe("127.0.0.1");
      expect((await call("tools/list", {}, { Authorization: "Bearer wrong" })).status).toBe(401);
      expect((await call("tools/list", {}, { Origin: "http://evil.example" })).status).toBe(403);
      expect((await call("tools/list", {}, { Host: "evil.example" })).status).toBe(403);
      expect(calls).toEqual([]);
      expect((await (await call("initialize")).json()).result.capabilities).toEqual({ tools: {} });
      const list = await (await call("tools/list")).json();
      expect(list.result.tools.map((tool: { name: string }) => tool.name)).toEqual([
        "inspect_model",
        "render_view_png",
        "export_step",
      ]);
      for (const params of [
        { name: "exec", arguments: { model } },
        { name: "inspect_model", arguments: { model: "--help" } },
        { name: "inspect_model", arguments: { model, command: "sh" } },
      ])
        expect((await (await call("tools/call", params)).json()).error.code).toBe(-32602);
      expect(calls).toEqual([]);
      expect(
        (await (await call("tools/call", { name: "inspect_model", arguments: { model } })).json())
          .result.content[0]?.text,
      ).toBe("model result");
      expect(calls).toEqual([`inspect_model:${model}`]);
      expect(
        (
          await request(server.endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${server.token}`,
            },
            body: "x".repeat(65537),
          })
        ).status,
      ).toBe(413);
    } finally {
      await server.stop();
    }
    await expect(request(server.endpoint)).rejects.toThrow();
  });
  it("rotates credentials on every enable and aborts work on disable", async () => {
    let signal: AbortSignal | undefined;
    const first = await startLocalMcp(async (_tool, _model, current) => {
      signal = current;
      return { content: [] };
    });
    await request(first.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${first.token}` },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "inspect_model",
          arguments: { model: "12345678-1234-1234-1234-123456789abc" },
        },
      }),
    });
    await first.stop();
    expect(signal?.aborted).toBe(true);
    const second = await startLocalMcp(async () => ({}));
    try {
      expect(second.token).not.toBe(first.token);
    } finally {
      await second.stop();
    }
  });
});
