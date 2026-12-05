# Connect a local CAD client

In the Studio Mac app, open Settings → Engineering → Local CAD connections and enable **Allow local MCP clients**. Keep Studio open. Copy the endpoint and authentication token from that section. It starts off, stops when disabled or Studio quits, and uses a fresh endpoint and token each time it is enabled.

This initial connection can inspect an already-built model, render it to PNG, or export STEP. Use the model's document UUID, as shown by Studio's CAD tools. It cannot edit parameters, rebuild scripts, list the editable feature tree, validate arbitrary geometry, or generate drawings. These require a later integration with model-edit approvals. No shell or arbitrary tool proxy is exposed.

For Claude Code, connect using its HTTP MCP configuration:

```sh
claude mcp add --transport http studio-cad http://127.0.0.1:PORT/mcp --header "Authorization: Bearer TOKEN"
```

Replace PORT and TOKEN with the values from Studio. Treat the token as a password; the command may be retained in shell history. You can also add the endpoint and Authorization header through your client's configuration UI.

For Cursor, add an HTTP server in MCP settings, or add an entry to its MCP configuration:

```json
{
  "mcpServers": {
    "studio-cad": {
      "url": "http://127.0.0.1:PORT/mcp",
      "headers": { "Authorization": "Bearer TOKEN" }
    }
  }
}
```

PNG and STEP outputs are written to Studio's own `cad-mcp-exports` folder, with unique names. The tool returns the path; PNGs also return the image. Only one CAD request runs at a time. The client must run locally: remote computers and browser-origin requests are refused. Windows is not supported by this initial connection.

Client configuration references: [Claude Code MCP](https://code.claude.com/docs/en/mcp) and [Cursor MCP documentation](https://cursor.com/docs/context/mcp).
