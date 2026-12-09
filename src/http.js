#!/usr/bin/env node
// Ponto de entrada: servidor MCP do ARGUS via Streamable HTTP (conector remoto).
import { createRequire } from "node:module";
import { createHttpServer } from "./http-server.js";
import { SeedSource } from "./source.js";

const { version } = createRequire(import.meta.url)("../package.json");
const source = SeedSource.fromEnv();
const accessKey = process.env.ARGUS_ACCESS_KEY || undefined;
const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? "0.0.0.0";

const httpServer = createHttpServer({ source, version, accessKey });
httpServer.listen(port, host, () => {
  console.error(
    `argus-mcp ${version} (HTTP) em http://${host}:${port}/mcp ` +
      `(fonte: ${source.describe()}; chave de acesso: ${accessKey ? "exigida" : "não"})`,
  );
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => httpServer.close(() => process.exit(0)));
}
