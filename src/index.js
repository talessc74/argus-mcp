#!/usr/bin/env node
// Ponto de entrada: servidor MCP do ARGUS via stdio.
import { createRequire } from "node:module";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";
import { SeedSource } from "./source.js";

const { version } = createRequire(import.meta.url)("../package.json");
const source = SeedSource.fromEnv();
const server = createServer(source, { version });
await server.connect(new StdioServerTransport());
console.error(`argus-mcp ${version} pronto (fonte: ${source.describe()})`);
