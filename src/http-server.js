// Servidor HTTP do ARGUS: o mesmo servidor MCP, pelo transporte Streamable HTTP,
// para uso como conector remoto (claude.ai, Claude Duet e outros clientes web).
//
// Modo sem sessão (stateless): cada POST em /mcp cria um servidor MCP e um
// transporte novos, que compartilham a mesma SeedSource (e o cache dela).
// Assim qualquer réplica atende qualquer requisição e nada fica em memória
// entre chamadas além do cache das seeds.

import { createServer as createHttp } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer as createMcpServer } from "./server.js";

const MCP_PATH = "/mcp";

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

const rpcError = (res, status, message, headers) =>
  sendJson(res, status, { jsonrpc: "2.0", error: { code: -32000, message }, id: null }, headers);

function sameKey(given, expected) {
  const a = Buffer.from(given ?? "");
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Chave enviada como "Authorization: Bearer <chave>" ou "?key=<chave>". */
function keyFrom(req, url) {
  const auth = req.headers.authorization ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return url.searchParams.get("key");
}

/**
 * @param {object} opts
 * @param {import("./source.js").SeedSource} opts.source
 * @param {string} [opts.version]
 * @param {string} [opts.accessKey] Se definida, /mcp exige essa chave.
 */
export function createHttpServer({ source, version, accessKey } = {}) {
  return createHttp(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");

    if (url.pathname === "/" || url.pathname === "/health") {
      if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "Use GET." }, { allow: "GET, HEAD" });
      return sendJson(res, 200, { status: "ok", name: "argus-mcp", version, mcp: MCP_PATH });
    }

    if (url.pathname !== MCP_PATH) return sendJson(res, 404, { error: "Não encontrado. O MCP fica em /mcp." });

    if (accessKey && !sameKey(keyFrom(req, url), accessKey)) {
      return rpcError(res, 401, "Chave de acesso ausente ou errada.", { "www-authenticate": "Bearer" });
    }

    // Sem sessão não há stream de notificações (GET) nem sessão a encerrar (DELETE).
    if (req.method !== "POST") return rpcError(res, 405, "Método não permitido. Use POST.", { allow: "POST" });

    const server = createMcpServer(source, { version });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch (err) {
      console.error("Erro ao atender /mcp:", err);
      if (!res.headersSent) rpcError(res, 500, "Erro interno do servidor.");
    }
  });
}
