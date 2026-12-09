// Servidor MCP do ARGUS: expõe protocolo e seeds como resources, prompts e tools.

import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  buildBrief,
  checkVocabulary,
  resolveImpasse,
  resolveSeedIds,
  seedSummary,
} from "./argus.js";

const json = (value) => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });
const text = (value) => ({ content: [{ type: "text", text: value }] });
const fail = (message) => ({ isError: true, content: [{ type: "text", text: message }] });
const readOnly = { readOnlyHint: true, openWorldHint: true };

export function createServer(source, { version = "0.1.0" } = {}) {
  const server = new McpServer({ name: "argus", version });

  // ---------- Resources ----------

  server.registerResource(
    "protocolo",
    "argus://protocolo",
    {
      title: "Protocolo ARGUS (ARGUS.md)",
      description: "O protocolo completo de vigilância, convocação, deliberação, convergência, impasse e assinatura.",
      mimeType: "text/markdown",
    },
    async (uri) => {
      const snap = await source.load();
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: snap.protocol }] };
    },
  );

  server.registerResource(
    "galeras",
    "argus://galeras",
    {
      title: "Galeras e seeds",
      description: "As equipes do ARGUS e as seeds de cada uma, com ref e jurisdição.",
      mimeType: "application/json",
    },
    async (uri) => {
      const snap = await source.load();
      return {
        contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(snap.galeras, null, 2) }],
      };
    },
  );

  server.registerResource(
    "seed",
    new ResourceTemplate("argus://seeds/{id}", {
      list: async () => {
        const snap = await source.load();
        return {
          resources: [...snap.seeds.keys()].map((id) => ({
            uri: `argus://seeds/${id}`,
            name: id,
            description: seedSummary(snap, id).jurisdiction ?? undefined,
            mimeType: "application/json",
          })),
        };
      },
      complete: {
        id: async (value) => {
          const snap = await source.load();
          return [...snap.seeds.keys()].filter((id) => id.startsWith(value.toUpperCase()));
        },
      },
    }),
    { title: "Seed", description: "O JSON completo de uma seed.", mimeType: "application/json" },
    async (uri, { id }) => {
      const snap = await source.load();
      const seed = snap.seeds.get(String(id).toUpperCase());
      if (!seed) throw new Error(`Seed desconhecida: ${id}`);
      return { contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(seed, null, 2) }] };
    },
  );

  // ---------- Tools ----------

  server.registerTool(
    "list_seeds",
    {
      title: "Listar seeds",
      description:
        "Lista as seeds do ARGUS (id, ref, galera, jurisdição, âncora semântica). Filtre por galera: codigo, ux, seguranca, qa, governanca, design.",
      inputSchema: { galera: z.string().optional().describe("Filtra por galera, ex.: 'seguranca'.") },
      annotations: readOnly,
    },
    async ({ galera }) => {
      const snap = await source.load();
      const { ids, unknown } = resolveSeedIds(snap, { galeras: galera ? [galera] : ["todos"] });
      if (unknown.length) return fail(`Não encontrei ${unknown.join(", ")}. Galeras: ${snap.galeras.map((g) => g.slug).join(", ")}.`);
      return json({ protocolo: snap.version, fonte: source.describe(), seeds: ids.map((id) => seedSummary(snap, id)) });
    },
  );

  server.registerTool(
    "get_seed",
    {
      title: "Ler uma seed",
      description: "Devolve o JSON completo de uma seed (kernel_logic, decision_gates, vocabulary_filter, semantic_anchor).",
      inputSchema: { id: z.string().describe("ID da seed, ex.: 'SCOUT'.") },
      annotations: readOnly,
    },
    async ({ id }) => {
      const snap = await source.load();
      const seed = snap.seeds.get(id.trim().toUpperCase());
      if (!seed) return fail(`Seed desconhecida: ${id}. Seeds: ${[...snap.seeds.keys()].join(", ")}.`);
      return json(seed);
    },
  );

  server.registerTool(
    "convene",
    {
      title: "Convocar a mesa",
      description:
        "ARGUS convoca galeras e/ou seeds para uma tarefa e devolve o briefing da deliberação: kernels das seeds ativas, regras do protocolo e o formato de assinatura coletiva. O modelo que chamou conduz a deliberação a partir desse briefing.",
      inputSchema: {
        task: z.string().min(1).describe("O que precisa ser decidido, revisado ou construído."),
        galeras: z.array(z.string()).optional().describe("Galeras a convocar: codigo, ux, seguranca, qa, governanca, design ou 'todos'."),
        seeds: z.array(z.string()).optional().describe("Seeds avulsas a convocar, ex.: ['SCOUT', 'POLARBEAR']."),
      },
      annotations: readOnly,
    },
    async ({ task, galeras = [], seeds = [] }) => {
      const snap = await source.load();
      if (galeras.length === 0 && seeds.length === 0) {
        return fail(
          "Informe ao menos uma galera ou seed. Use a tabela de convocação da Seção II do protocolo (resource argus://protocolo) para escolher pelo contexto.",
        );
      }
      const { ids, unknown } = resolveSeedIds(snap, { galeras, seeds });
      if (unknown.length) return fail(`Não encontrei ${unknown.join(", ")}.`);
      return text(buildBrief(snap, task, ids));
    },
  );

  server.registerTool(
    "check_vocabulary",
    {
      title: "Verificar vocabulário proibido",
      description:
        "Verifica um output contra o vocabulário proibido global (Seção VII) e o das seeds ativas. Uma palavra proibida invalida o output inteiro.",
      inputSchema: {
        text: z.string().describe("O output a verificar."),
        seeds: z.array(z.string()).optional().describe("Seeds ativas; seus termos proibidos também valem."),
      },
      annotations: readOnly,
    },
    async ({ text: body, seeds = [] }) => {
      const snap = await source.load();
      const { ids, unknown } = resolveSeedIds(snap, { seeds });
      if (unknown.length) return fail(`Não encontrei ${unknown.join(", ")}.`);
      return json(checkVocabulary(snap, body, ids));
    },
  );

  server.registerTool(
    "resolve_impasse",
    {
      title: "Arbitrar impasse",
      description:
        "Aplica a hierarquia de resolução (Seção V) às seeds em tensão e diz qual prevalece no ponto em conflito. O resto da deliberação continua coletivo.",
      inputSchema: { seeds: z.array(z.string()).min(2).describe("Seeds em tensão ativa.") },
      annotations: readOnly,
    },
    async ({ seeds }) => {
      const snap = await source.load();
      const { ids, unknown } = resolveSeedIds(snap, { seeds });
      if (unknown.length) return fail(`Não encontrei ${unknown.join(", ")}.`);
      return json(resolveImpasse(snap, ids));
    },
  );

  // ---------- Prompts ----------

  server.registerPrompt(
    "argus",
    {
      title: "Argus, convoca a mesa",
      description: "Coloca o modelo no papel de ARGUS para uma tarefa, com a galera indicada (ou escolhida pelo contexto).",
      argsSchema: {
        tarefa: z.string().describe("A tarefa a deliberar."),
        galera: z.string().optional().describe("codigo, ux, seguranca, qa, governanca, design ou todos. Vazio: ARGUS escolhe pelo contexto."),
      },
    },
    async ({ tarefa, galera }) => {
      const snap = await source.load();
      let body;
      if (galera) {
        const { ids, unknown } = resolveSeedIds(snap, { galeras: [galera] });
        if (unknown.length) throw new Error(`Não encontrei ${unknown.join(", ")}.`);
        body = buildBrief(snap, tarefa, ids);
      } else {
        body =
          `Você é ARGUS. Leia o protocolo abaixo, responda às quatro perguntas da Seção I e escolha a equipe pela tabela da Seção II. ` +
          `Depois chame a tool \`convene\` com essa equipe e conduza a deliberação.\n\n## Tarefa\n\n${tarefa}\n\n---\n\n${snap.protocol}`;
      }
      return { messages: [{ role: "user", content: { type: "text", text: body } }] };
    },
  );

  return server;
}
