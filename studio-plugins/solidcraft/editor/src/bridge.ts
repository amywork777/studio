/**
 * The page's link to Studio, the host that frames it: MCP Apps JSON-RPC over postMessage
 * (spec 2026-01-26). The page asks for `tools/call` on its own server, the same process the
 * thread's agent uses, and hears the result of the call that opened it and changes to the host's
 * context (its theme and colours).
 */

export interface HostContext {
  readonly "studio/editLayout"?: "manual" | "ai";
  readonly "studio/working"?: { readonly working: true } | null;
  readonly "studio/nativeLease"?: number;
  readonly "studio/nativePresentation"?: "narrow" | "full";
  readonly "studio/nativeScope"?: string;
  readonly "studio/focus"?: { path: string; line: number; nonce: number } | null;
  readonly "studio/select"?: {
    references: readonly string[];
    nonce: number;
    file: string | null;
  } | null;
  readonly "studio/canAddContext"?: boolean;
  readonly "studio/viewerControls"?: unknown;
  readonly theme?: "light" | "dark";
  readonly styles?: { readonly variables?: Readonly<Record<string, string>> };
}

export interface ToolResult {
  readonly content?: ReadonlyArray<{ readonly type: string; readonly text?: string }>;
  readonly structuredContent?: unknown;
  readonly isError?: boolean;
}

interface Message {
  readonly jsonrpc?: string;
  readonly id?: string | number;
  readonly method?: string;
  readonly params?: Record<string, unknown>;
  readonly result?: unknown;
  readonly error?: { readonly message?: string };
}

const PROTOCOL_VERSION = "2026-01-26";

export function createBridge() {
  let next = 0;
  const pending = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  let context: HostContext = {};
  const contextListeners = new Set<(context: HostContext) => void>();
  let opened: ToolResult | null = null;
  const openedListeners = new Set<(result: ToolResult) => void>();

  const post = (message: Message) => window.parent.postMessage({ jsonrpc: "2.0", ...message }, "*");

  function request<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = `editor-${(next += 1)}`;
    return new Promise<T>((resolve, reject) => {
      pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      post({ id, method, params });
    });
  }

  window.addEventListener("message", (event: MessageEvent<Message>) => {
    if (event.source !== window.parent) return;
    const message = event.data;
    if (message === null || typeof message !== "object" || message.jsonrpc !== "2.0") return;
    if (message.method === undefined && message.id !== undefined) {
      const waiting = pending.get(String(message.id));
      if (waiting === undefined) return;
      pending.delete(String(message.id));
      if (message.error) waiting.reject(new Error(message.error.message ?? "The host refused"));
      else waiting.resolve(message.result);
      return;
    }
    if (message.method === "ui/resource-teardown" && message.id !== undefined) {
      post({ id: message.id, result: {} });
    } else if (message.method === "ping" && message.id !== undefined) {
      post({ id: message.id, result: {} });
    } else if (message.method === "ui/notifications/tool-result") {
      opened = (message.params ?? {}) as ToolResult;
      for (const listener of openedListeners) listener(opened);
    } else if (message.method === "ui/notifications/host-context-changed") {
      context = { ...context, ...(message.params as HostContext) };
      for (const listener of contextListeners) listener(context);
    }
  });

  return {
    addContext(content: readonly unknown[]) {
      return request("ui/update-model-context", { content });
    },
    /** Sends a message to this thread's agent, as the person. */
    sendMessage(text: string) {
      return request("ui/message", { role: "user", content: [{ type: "text", text }] });
    },
    notify(method: string, params: Record<string, unknown>) {
      post({ method, params });
    },
    openFile(path: string) {
      return request("studio/open-file", { path });
    },
    async initialize(): Promise<HostContext> {
      const result = await request<{ hostContext?: HostContext }>("ui/initialize", {
        protocolVersion: PROTOCOL_VERSION,
        appInfo: { name: "studio-part-editor", version: "1" },
        appCapabilities: { availableDisplayModes: ["inline"] },
      });
      context = result.hostContext ?? {};
      post({ method: "ui/notifications/initialized", params: {} });
      return context;
    },
    async readChunk(uri: string): Promise<string> {
      const result = await request<ToolResult & { contents?: { blob: string }[] }>(
        "resources/read",
        { uri },
      );
      const blob = result.contents?.[0]?.blob;
      if (blob === undefined)
        throw new Error(result.content?.[0]?.text || "Missing SolidCraft runtime.");
      return blob;
    },
    async readText(uri: string): Promise<string> {
      const result = await request<{ contents?: { text?: string }[] }>("resources/read", { uri });
      const text = result.contents?.[0]?.text;
      if (typeof text !== "string") throw new Error("Missing runtime identity.");
      return text;
    },
    /** A tool on this page's server; its structured reply, or an Error with the tool's message. */
    async call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      const lease = context["studio/nativeLease"];
      const result = await request<ToolResult>("tools/call", {
        name,
        arguments: { ...args, ...(lease === undefined ? {} : { _studioLease: lease }) },
      });
      if (lease !== context["studio/nativeLease"])
        throw new Error("The native document changed during this request.");
      if (result.isError) {
        const text = (result.content ?? [])
          .map((item) => item.text ?? "")
          .join(" ")
          .trim();
        throw new Error(text || `${name} failed`);
      }
      return result.structuredContent as T;
    },
    /** Tells the thread what the engineer did, for the agent's next turn (Studio puts it in the composer). */
    async tellThread(text: string): Promise<void> {
      await request("ui/update-model-context", { content: [{ type: "text", text }] });
    },
    onContext(listener: (context: HostContext) => void) {
      contextListeners.add(listener);
      return () => {
        contextListeners.delete(listener);
      };
    },
    /** The result of the call that opened the page (which design it opened on). */
    onOpened(listener: (result: ToolResult) => void) {
      if (opened !== null) listener(opened);
      openedListeners.add(listener);
      return () => {
        openedListeners.delete(listener);
      };
    },
  };
}

export type Bridge = ReturnType<typeof createBridge>;
