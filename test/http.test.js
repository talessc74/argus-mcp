// Teste ponta a ponta do transporte HTTP: um cliente MCP real fala com o
// servidor via Streamable HTTP, com e sem chave de acesso.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createHttpServer } from "../src/http-server.js";
import { SeedSource } from "../src/source.js";

const localDir = fileURLToPath(new URL("./fixtures/", import.meta.url));

async function start(opts = {}) {
  const http = createHttpServer({ source: new SeedSource({ localDir }), version: "0.0.0-test", ...opts });
  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${http.address().port}`;
  return { base, stop: () => new Promise((resolve) => http.close(resolve)) };
}

async function connect(url, requestInit) {
  const client = new Client({ name: "teste-http", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit }));
  return client;
}

test("health responde ok", async () => {
  const { base, stop } = await start();
  try {
    const res = await fetch(`${base}/health`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).status, "ok");
    assert.equal((await fetch(`${base}/outra`)).status, 404);
  } finally {
    await stop();
  }
});

test("cliente MCP usa tools, resources e prompts via HTTP", async () => {
  const { base, stop } = await start();
  const client = await connect(`${base}/mcp`);
  try {
    const tools = (await client.listTools()).tools.map((t) => t.name).sort();
    assert.deepEqual(tools, ["check_vocabulary", "convene", "get_seed", "list_seeds", "resolve_impasse"]);

    const brief = await client.callTool({ name: "convene", arguments: { task: "Teste", galeras: ["seguranca"] } });
    assert.match(brief.content[0].text, /\[BETA\]/);

    const seed = await client.readResource({ uri: "argus://seeds/gama" });
    assert.match(seed.contents[0].text, /Kernel de GAMA/);

    const prompt = await client.getPrompt({ name: "argus", arguments: { tarefa: "Revisar", galera: "codigo" } });
    assert.match(prompt.messages[0].content.text, /\[ALFA\]/);
  } finally {
    await client.close();
    await stop();
  }
});

test("GET em /mcp é recusado no modo sem sessão", async () => {
  const { base, stop } = await start();
  try {
    const res = await fetch(`${base}/mcp`);
    assert.equal(res.status, 405);
  } finally {
    await stop();
  }
});

test("com ARGUS_ACCESS_KEY, /mcp exige a chave (Bearer ou ?key=)", async () => {
  const { base, stop } = await start({ accessKey: "segredo-de-teste" });
  try {
    await assert.rejects(connect(`${base}/mcp`));
    await assert.rejects(connect(`${base}/mcp?key=errada`));

    const viaQuery = await connect(`${base}/mcp?key=segredo-de-teste`);
    assert.equal((await viaQuery.listTools()).tools.length, 5);
    await viaQuery.close();

    const viaBearer = await connect(`${base}/mcp`, { headers: { authorization: "Bearer segredo-de-teste" } });
    assert.equal((await viaBearer.listTools()).tools.length, 5);
    await viaBearer.close();

    assert.equal((await fetch(`${base}/health`)).status, 200);
  } finally {
    await stop();
  }
});
