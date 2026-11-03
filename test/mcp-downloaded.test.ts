import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { startServer } from "../src/core/server/index.js";

test("MCP downloaded lists, details, and edits identify files and packs", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prnlb-mcp-downloaded-"));
  const info = await startServer({ userDataDir: root, port: 0 });
  const client = new Client({ name: "downloaded-test", version: "1" });
  const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${info.port}/mcp`));
  async function call(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: args });
    assert.notEqual(result.isError, true);
    assert.ok(Array.isArray(result.content));
    const block = result.content[0];
    assert.equal(block?.type, "text");
    return JSON.parse(block.text as string);
  }
  try {
    info.app.saveConfig({ ...info.app.loadConfig(), mcp: { enabled: true } });
    const store = info.app.getDownloadedStore();
    for (const kind of ["file", "pack"] as const) {
      store.insert({ kind, fileName: kind, filePath: path.join(root, kind), title: null,
        topicUrl: null, postImage: null, cachedImage: null, starring: null,
        productionDate: null, duration: null, size: null });
    }
    await client.connect(transport);
    const list = await call("get_downloaded_items", {});
    assert.equal(list.total, 2);
    assert.deepEqual(list.items.map((item: { type: string }) => item.type).sort(), ["file", "pack"]);
    for (const listed of list.items) {
      assert.equal(listed.type, listed.kind);
      const item = { type: "downloaded", id: listed.id };
      assert.equal((await call("get_item_details", { item })).type, listed.kind);
      assert.equal((await call("edit_item_details", { item, fields: { comments: "Reviewed" } })).type, listed.kind);
    }
  } finally {
    if (transport.sessionId) await transport.terminateSession();
    await client.close();
    await new Promise<void>((resolve, reject) => info.server.close(error => error ? reject(error) : resolve()));
    info.app.getDownloadedStore().close();
    info.app.getTopicStore().close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
