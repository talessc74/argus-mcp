# argus-mcp

Servidor MCP que leva o **ARGUS** e suas **30 seeds de governança** para
qualquer ferramenta compatível com MCP: Claude Desktop, Claude Code, Cursor,
VS Code e outras.

As seeds não ficam aqui. O servidor busca o `ARGUS.md` e os JSONs ao vivo de
[`argus-xdrs-governance`](https://github.com/talessc74/Governan-a-e-xdrs), a
fonte única de verdade, então qualquer seed nova aparece sozinha.

O porquê de cada escolha está em [docs/DESIGN.md](docs/DESIGN.md).

## O que o servidor oferece

**Tools**

| Tool | Para quê |
|---|---|
| `list_seeds` | Lista seeds (filtro opcional por galera: `codigo`, `ux`, `seguranca`, `qa`, `governanca`, `design`) |
| `get_seed` | JSON completo de uma seed |
| `convene` | Convoca galeras e/ou seeds para uma tarefa e devolve o briefing da mesa |
| `check_vocabulary` | Verifica um texto contra o vocabulário proibido global e das seeds ativas |
| `resolve_impasse` | Diz qual seed prevalece num impasse, pela hierarquia da Seção V |

**Resources:** `argus://protocolo`, `argus://galeras`, `argus://seeds/{id}`

**Prompt:** `argus` (argumentos `tarefa` e, opcional, `galera`)

## Instalação

Requer Node.js 18 ou mais novo.

```bash
git clone https://github.com/talessc74/argus-mcp.git ~/argus-mcp
cd ~/argus-mcp && npm ci
```

### Claude Code

```bash
claude mcp add argus --scope user -- node ~/argus-mcp/src/index.js
```

### Claude Desktop, Cursor e outros

Adicione ao arquivo de configuração MCP do cliente (no Claude Desktop:
Settings → Developer → Edit Config):

```json
{
  "mcpServers": {
    "argus": {
      "command": "node",
      "args": ["/caminho/absoluto/para/argus-mcp/src/index.js"]
    }
  }
}
```

### Conector remoto (claude.ai, Claude Duet e outros)

O mesmo servidor roda por HTTP (transporte Streamable HTTP), para ser
adicionado como conector remoto pelo endereço:

```bash
npm run start:http        # escuta em http://0.0.0.0:8080/mcp
```

- `POST /mcp`: o endpoint MCP (modo sem sessão).
- `GET /health`: verificação de saúde, sempre sem chave.

Para publicar, há um `Dockerfile` pronto (porta em `$PORT`, padrão 8080),
que serve para Cloud Run, Render e similares. Depois, no cliente, adicione um
conector personalizado com a URL `https://<seu-host>/mcp`.

## Como usar

Peça ao modelo normalmente, por exemplo: *"Argus, chama a galera de
segurança para revisar este fluxo de login"*. Ele chama `convene`, delibera
com os kernels das seeds e assina o output no formato `[SEED] ...`.

No Claude Desktop também dá para escolher o prompt **argus** no menu de
prompts.

## Configuração opcional

| Variável | Padrão | Uso |
|---|---|---|
| `ARGUS_SOURCE_URL` | raw de `Governan-a-e-xdrs/main/.seeds` | Outra fonte, ex.: outro branch |
| `ARGUS_SEEDS_DIR` | não definido | Lê `ARGUS.md` e seeds de uma pasta local (offline ou testes) |
| `ARGUS_CACHE_TTL_MS` | `600000` | Por quanto tempo reutilizar o que foi baixado |
| `PORT` | `8080` | Porta do modo HTTP |
| `HOST` | `0.0.0.0` | Interface do modo HTTP |
| `ARGUS_ACCESS_KEY` | não definido | Se definida, o `/mcp` do modo HTTP exige essa chave, como `Authorization: Bearer <chave>` ou `?key=<chave>` na URL |

Atrás de um proxy corporativo, rode o Node com `NODE_USE_ENV_PROXY=1` para ele
respeitar `HTTPS_PROXY`.

## Desenvolvimento

```bash
npm test
```

Os testes usam seeds fictícias em `test/fixtures/` (não uma cópia das seeds
reais) e incluem um cliente MCP de verdade falando com o servidor via stdio e via
HTTP.
