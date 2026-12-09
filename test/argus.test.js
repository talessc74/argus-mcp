import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { SeedSource, galeraSlug, parseHierarchy } from "../src/source.js";
import { buildBrief, checkVocabulary, resolveImpasse, resolveSeedIds } from "../src/argus.js";

const localDir = fileURLToPath(new URL("./fixtures/", import.meta.url));
const load = () => new SeedSource({ localDir }).load();

test("galeraSlug tira acento e prefixo", () => {
  assert.equal(galeraSlug("Galera de Segurança"), "seguranca");
  assert.equal(galeraSlug("Galera do Código"), "codigo");
  assert.equal(galeraSlug("Galera de UX"), "ux");
});

test("inventário descobre galeras e seeds a partir de ARGUS.md", async () => {
  const snap = await load();
  assert.equal(snap.version, "9.9.9");
  assert.deepEqual(snap.galeras.map((g) => g.slug), ["codigo", "seguranca"]);
  assert.deepEqual([...snap.seeds.keys()].sort(), ["ALFA", "BETA", "GAMA"]);
  assert.deepEqual(snap.globalProhibited, ["hack", "depois arrumamos", "good enough", "segurança de perímetro"]);
});

test("hierarquia em ordem de posição", async () => {
  const snap = await load();
  assert.deepEqual(parseHierarchy(snap.protocol).map((h) => h.id), ["ALFA", "BETA", "GAMA"]);
});

test("resolveSeedIds aceita galera com acento, 'todos' e seeds avulsas sem repetir", async () => {
  const snap = await load();
  assert.deepEqual(resolveSeedIds(snap, { galeras: ["Segurança"], seeds: ["alfa", "beta"] }).ids, ["BETA", "ALFA"]);
  assert.deepEqual(resolveSeedIds(snap, { galeras: ["todos"] }).ids, ["ALFA", "GAMA", "BETA"]);
  assert.deepEqual(resolveSeedIds(snap, { seeds: ["ZETA"] }).unknown, ['seed "ZETA"']);
});

test("checkVocabulary pega termo global e da seed, sem falso positivo", async () => {
  const snap = await load();
  assert.equal(checkVocabulary(snap, "Fizemos um hackathon ótimo.").valid, true);
  const r = checkVocabulary(snap, "Isso é um HACK, depois  arrumamos. Gambiarra alfa.", ["ALFA"]);
  assert.deepEqual(r.hits.map((h) => h.source), ["GLOBAL", "GLOBAL", "ALFA"]);
  assert.equal(checkVocabulary(snap, "seguranca de perimetro").valid, false);
});

test("resolveImpasse: maior posição prevalece", async () => {
  const snap = await load();
  assert.equal(resolveImpasse(snap, ["GAMA", "BETA"]).prevails.id, "BETA");
});

test("buildBrief traz kernels, seções do protocolo e linhas de assinatura", async () => {
  const snap = await load();
  const brief = buildBrief(snap, "Revisar login", ["ALFA", "BETA"]);
  assert.match(brief, /Kernel de ALFA\./);
  assert.match(brief, /Protocolo — VI\. Protocolo de Assinatura/);
  assert.match(brief, /\[BETA\] <contribuição/);
  assert.doesNotMatch(brief, /Kernel de GAMA/);
});

test("fonte remota usa a URL raw e falha com mensagem clara", async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    return { ok: false, status: 404, text: async () => "" };
  };
  const src = new SeedSource({ baseUrl: "https://exemplo/.seeds/", fetchImpl });
  await assert.rejects(src.load(), /HTTP 404/);
  assert.deepEqual(seen, ["https://exemplo/.seeds/ARGUS.md"]);
});
