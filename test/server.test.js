// Teste ponta a ponta: um cliente MCP real fala com o servidor via stdio.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const localDir = fileURLToPath(new URL("./fixtures/", import.meta.url));
const entry = fileURLToPath(new URL("../src/index.js", import.meta.url));

test("cliente MCP lista e chama tools, resources e prompts", async () => {
  const client = new Client({ name: "teste", version: "0.0.0" });
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [entry], env: { ...process.env, ARGUS_SEEDS_DIR: localDir }, stderr: "ignore" }),
  );
  try {
    const tools = (await client.listTools()).tools.map((t) => t.name).sort();
    assert.deepEqual(tools, ["check_vocabulary", "convene", "get_seed", "list_seeds", "resolve_impasse"]);

    const list = JSON.parse((await client.callTool({ name: "list_seeds", arguments: { galera: "codigo" } })).content[0].text);
    assert.deepEqual(list.seeds.map((s) => s.id), ["ALFA", "GAMA"]);

    const brief = await client.callTool({ name: "convene", arguments: { task: "Teste", galeras: ["seguranca"] } });
    assert.match(brief.content[0].text, /\[BETA\]/);

    const bad = await client.callTool({ name: "get_seed", arguments: { id: "nada" } });
    assert.equal(bad.isError, true);

    const resources = (await client.listResources()).resources.map((r) => r.uri);
    assert.ok(resources.includes("argus://protocolo"));
    assert.ok(resources.includes("argus://seeds/BETA"));
    const seed = await client.readResource({ uri: "argus://seeds/gama" });
    assert.match(seed.contents[0].text, /Kernel de GAMA/);

    const prompt = await client.getPrompt({ name: "argus", arguments: { tarefa: "Revisar", galera: "codigo" } });
    assert.match(prompt.messages[0].content.text, /\[ALFA\]/);
  } finally {
    await client.close();
  }
});
