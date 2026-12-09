// Carrega o protocolo ARGUS e as seeds da fonte única de verdade
// (talessc74/Governan-a-e-xdrs). Nada é duplicado neste repositório:
// tudo é buscado ao vivo (ou de um diretório local, se configurado)
// e mantido em cache por um tempo limitado.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const DEFAULT_BASE_URL =
  "https://raw.githubusercontent.com/talessc74/Governan-a-e-xdrs/main/.seeds";

const DEFAULT_TTL_MS = 10 * 60 * 1000;

/** Remove acentos e baixa a caixa: "Galera de Segurança" -> "galera de seguranca". */
export function fold(text) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** "Galera de Segurança" -> "seguranca"; "Galera do Código" -> "codigo". */
export function galeraSlug(title) {
  return fold(title)
    .replace(/^galera\s+d[aoe]s?\s+/, "")
    .trim()
    .replace(/\s+/g, "-");
}

/** Recorta uma seção "## <prefixo>..." de ARGUS.md até a próxima "## ". */
export function extractSection(markdown, prefix) {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => l.startsWith(`## ${prefix}`));
  if (start === -1) return "";
  let end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  if (end === -1) end = lines.length;
  return lines.slice(start, end).join("\n").replace(/\n-{3,}\s*$/, "").trim();
}

/**
 * Lê o inventário (Seção VIII) de ARGUS.md: as galeras e as seeds de cada uma.
 * É daqui que a lista de seeds é descoberta, para não depender da GitHub API.
 */
export function parseInventory(markdown) {
  const section = extractSection(markdown, "VIII.");
  const galeras = [];
  let current = null;
  for (const line of section.split("\n")) {
    const heading = line.match(/^###\s+(.+?)\s*$/);
    if (heading) {
      current = { slug: galeraSlug(heading[1]), name: heading[1], seeds: [] };
      galeras.push(current);
      continue;
    }
    const row = line.match(/^\|\s*([A-Z][A-Z0-9_]*)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/);
    if (current && row && row[1] !== "Seed") {
      current.seeds.push({ id: row[1], ref: row[2], jurisdiction: row[3] });
    }
  }
  return galeras.filter((g) => g.seeds.length > 0);
}

/** Hierarquia de resolução de impasse (Seção V): lista ordenada de IDs de seed. */
export function parseHierarchy(markdown) {
  const section = extractSection(markdown, "V.");
  const order = [];
  for (const line of section.split("\n")) {
    const m = line.match(/^\s*(\d+)\.\s+(.+?)\s+\*\(([^)]+)\)\*\s*$/);
    if (m) order.push({ rank: Number(m[1]), id: m[3].trim().toUpperCase(), criterion: m[2].trim() });
  }
  return order.sort((a, b) => a.rank - b.rank);
}

/** Vocabulário proibido global (Seção VII). */
export function parseGlobalProhibited(markdown) {
  const section = extractSection(markdown, "VII.");
  return section
    .split("\n")
    .filter((l) => l.startsWith(">"))
    .flatMap((l) => l.replace(/^>\s*/, "").split("·"))
    .map((t) => t.trim())
    .filter(Boolean);
}

export class SeedSource {
  /**
   * @param {object} [opts]
   * @param {string} [opts.baseUrl] URL raw da pasta .seeds na fonte.
   * @param {string} [opts.localDir] Diretório local com ARGUS.md e *.json (modo offline).
   * @param {number} [opts.ttlMs] Tempo de cache.
   * @param {typeof fetch} [opts.fetchImpl]
   */
  constructor(opts = {}) {
    this.baseUrl = (opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
    this.localDir = opts.localDir;
    this.ttlMs = opts.ttlMs ?? DEFAULT_TTL_MS;
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch;
    this.cache = null;
  }

  static fromEnv(env = process.env) {
    return new SeedSource({
      baseUrl: env.ARGUS_SOURCE_URL,
      localDir: env.ARGUS_SEEDS_DIR,
      ttlMs: env.ARGUS_CACHE_TTL_MS ? Number(env.ARGUS_CACHE_TTL_MS) : undefined,
    });
  }

  describe() {
    return this.localDir ? `diretório local ${this.localDir}` : this.baseUrl;
  }

  async readFile(name) {
    if (this.localDir) return readFile(join(this.localDir, name), "utf8");
    const url = `${this.baseUrl}/${encodeURIComponent(name)}`;
    let res;
    try {
      res = await this.fetchImpl(url);
    } catch (err) {
      throw new Error(`Falha de rede ao buscar ${url}: ${err.cause?.message ?? err.message}`);
    }
    if (!res.ok) throw new Error(`Falha ao buscar ${url}: HTTP ${res.status}`);
    return res.text();
  }

  /** Carrega (ou devolve do cache) o snapshot completo: protocolo, galeras e seeds. */
  async load({ force = false } = {}) {
    if (!force && this.cache && Date.now() - this.cache.loadedAt < this.ttlMs) {
      return this.cache;
    }
    const protocol = await this.readFile("ARGUS.md");
    const galeras = parseInventory(protocol);
    if (galeras.length === 0) {
      throw new Error("ARGUS.md não tem inventário de seeds legível (Seção VIII).");
    }
    const ids = [...new Set(galeras.flatMap((g) => g.seeds.map((s) => s.id)))];
    const entries = await Promise.all(
      ids.map(async (id) => {
        const raw = await this.readFile(`${id}.json`);
        try {
          return [id, JSON.parse(raw)];
        } catch (err) {
          throw new Error(`${id}.json não é JSON válido: ${err.message}`);
        }
      }),
    );
    const seeds = new Map(entries);
    this.cache = {
      loadedAt: Date.now(),
      protocol,
      version: protocol.match(/^#\s*Version:\s*(\S+)/m)?.[1] ?? "desconhecida",
      galeras,
      seeds,
      hierarchy: parseHierarchy(protocol),
      globalProhibited: parseGlobalProhibited(protocol),
    };
    return this.cache;
  }
}
