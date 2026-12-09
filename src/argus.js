// Funções puras do protocolo ARGUS sobre um snapshot carregado por SeedSource.
// O servidor MCP não delibera: ele entrega ao modelo do cliente o contexto
// exato (seeds + regras) e oferece verificações determinísticas.

import { extractSection, fold } from "./source.js";

export const ALL = "todos";

/** Índice id -> galera. */
function galeraOf(snapshot) {
  const map = new Map();
  for (const g of snapshot.galeras) for (const s of g.seeds) map.set(s.id, g);
  return map;
}

export function findGalera(snapshot, name) {
  const wanted = fold(name).replace(/^galera\s+d[aoe]s?\s+/, "").trim().replace(/\s+/g, "-");
  return snapshot.galeras.find((g) => g.slug === wanted);
}

/** Resolve nomes de seeds e galeras em uma lista ordenada e sem repetição de IDs. */
export function resolveSeedIds(snapshot, { seeds = [], galeras = [] } = {}) {
  const ids = [];
  const unknown = [];
  const add = (id) => {
    if (!ids.includes(id)) ids.push(id);
  };
  for (const name of galeras) {
    if (fold(name).trim() === ALL || fold(name).includes("todo mundo")) {
      snapshot.galeras.forEach((g) => g.seeds.forEach((s) => add(s.id)));
      continue;
    }
    const g = findGalera(snapshot, name);
    if (g) g.seeds.forEach((s) => add(s.id));
    else unknown.push(`galera "${name}"`);
  }
  for (const name of seeds) {
    const id = name.trim().toUpperCase();
    if (snapshot.seeds.has(id)) add(id);
    else unknown.push(`seed "${name}"`);
  }
  return { ids, unknown };
}

export function seedSummary(snapshot, id) {
  const g = galeraOf(snapshot).get(id);
  const entry = g?.seeds.find((s) => s.id === id);
  const seed = snapshot.seeds.get(id) ?? {};
  return {
    id,
    ref: entry?.ref ?? seed.ref ?? null,
    galera: g?.slug ?? null,
    jurisdiction: entry?.jurisdiction ?? null,
    semantic_anchor: seed.semantic_anchor ?? null,
  };
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Termos proibidos aplicáveis: globais + os de cada seed ativa. */
export function prohibitedTerms(snapshot, ids = []) {
  const terms = snapshot.globalProhibited.map((term) => ({ term, source: "GLOBAL" }));
  for (const id of ids) {
    const list = snapshot.seeds.get(id)?.vocabulary_filter?.prohibited ?? [];
    for (const term of list) terms.push({ term, source: id });
  }
  return terms;
}

/**
 * Procura vocabulário proibido num texto. Comparação sem acento e sem caixa,
 * respeitando limites de palavra (para "hack" não casar com "hackathon").
 */
export function checkVocabulary(snapshot, text, ids = []) {
  const haystack = fold(text);
  const hits = [];
  for (const { term, source } of prohibitedTerms(snapshot, ids)) {
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(fold(term)).replace(/[\s-]+/g, "[\\s-]+")}(?![\\p{L}\\p{N}])`,
      "u",
    );
    if (pattern.test(haystack)) hits.push({ term, source });
  }
  return { valid: hits.length === 0, hits };
}

/**
 * Seção V: entre as seeds em tensão, prevalece a de maior posição na hierarquia,
 * apenas no ponto em conflito.
 */
export function resolveImpasse(snapshot, ids) {
  const ranked = ids.map((id) => {
    const h = snapshot.hierarchy.find((x) => x.id === id);
    return { id, rank: h?.rank ?? null, criterion: h?.criterion ?? null };
  });
  const known = ranked.filter((r) => r.rank !== null).sort((a, b) => a.rank - b.rank);
  return {
    prevails: known[0] ?? null,
    ranking: [...known, ...ranked.filter((r) => r.rank === null)],
  };
}

/**
 * Monta o briefing da mesa de deliberação: tarefa, seeds convocadas com seus
 * kernels completos, regras do protocolo e o formato de assinatura esperado.
 */
export function buildBrief(snapshot, task, ids) {
  const parts = [];
  parts.push(`# ARGUS abre a mesa (protocolo v${snapshot.version})`);
  parts.push(`## Tarefa\n\n${task.trim()}`);
  parts.push(
    "## Seeds convocadas\n\n" +
      ids
        .map((id) => {
          const s = seedSummary(snapshot, id);
          return `- **${id}** (${s.galera ?? "sem galera"}) — ${s.jurisdiction ?? ""}`;
        })
        .join("\n"),
  );
  parts.push(
    "## Kernels das seeds\n\nCada seed fala só a partir do próprio `kernel_logic`, aplica os próprios `decision_gates` e respeita o próprio `vocabulary_filter`.\n\n" +
      ids
        .map((id) => `### ${id}\n\n\`\`\`json\n${JSON.stringify(snapshot.seeds.get(id), null, 2)}\n\`\`\``)
        .join("\n\n"),
  );
  for (const prefix of ["I.", "III.", "IV.", "V.", "VI.", "VII."]) {
    const section = extractSection(snapshot.protocol, prefix);
    if (section) parts.push(section.replace(/^## /, "## Protocolo — "));
  }
  parts.push(
    "## Formato de saída esperado\n\nDelibere na mesa (CONCORDA, COMPLEMENTA, TENSIONA, CEDE, ESCALA, ABSTÉM) até não haver tensão aberta. Depois emita o output coletivo, uma linha assinada por seed ativa:\n\n```\n" +
      ids.map((id) => `[${id}] <contribuição do domínio de ${id}>`).join("\n") +
      "\n```\n\nAntes de entregar, verifique o texto com a tool `check_vocabulary`. Se houver impasse, use `resolve_impasse` com as seeds em tensão.",
  );
  return parts.join("\n\n---\n\n");
}
