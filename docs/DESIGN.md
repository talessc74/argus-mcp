# Design: ARGUS e as seeds como servidor MCP

Status: proposta implementada na v0.1.0 deste repositório; transporte HTTP
acrescentado depois (seção "Transporte HTTP remoto").

## Problema

Hoje o ARGUS só funciona dentro do Claude Code, porque depende de um
`CLAUDE.md` e de uma pasta `.seeds/` copiados para cada projeto. O objetivo é
usar o ARGUS e as 30 seeds em qualquer ferramenta que fale MCP (Claude
Desktop, Claude Code, Cursor, VS Code, etc.) sem instalar nada no projeto.

## Restrições

1. **Fonte única de verdade.** As seeds e o `ARGUS.md` vivem em
   `talessc74/Governan-a-e-xdrs`. Este servidor não guarda cópia: busca ao
   vivo pela URL raw, como o `setup-governance.sh` já faz.
2. **Repositórios existentes intocados.** Nem `argus-governance` nem a fonte
   são alterados por este trabalho.
3. **Descoberta dinâmica.** Seed nova na fonte aparece no servidor sem mudar
   código.

## Decisão central: o servidor fornece contexto, o cliente delibera

Um servidor MCP não tem modelo próprio. A deliberação (CONCORDA, TENSIONA,
CEDE...) precisa acontecer no modelo do cliente. Então o servidor faz duas
coisas:

- **Entrega o contexto exato** da mesa: os kernels completos das seeds
  convocadas, as seções do protocolo que regem a deliberação e o formato de
  assinatura esperado.
- **Faz as verificações determinísticas** que o protocolo define e que um
  modelo erra com facilidade: vocabulário proibido e hierarquia de impasse.

Alternativa descartada: chamar um LLM dentro do servidor (sampling ou API
própria). Exige chave, custo e suporte do cliente a sampling, e tira do
usuário a visibilidade da deliberação. Pode virar uma tool opcional depois.

## Mapeamento para primitivas MCP

| Conceito ARGUS | Primitiva MCP | Nome |
|---|---|---|
| Protocolo completo (`ARGUS.md`) | Resource | `argus://protocolo` |
| Galeras e seus membros (Seção VIII) | Resource | `argus://galeras` |
| Uma seed (JSON completo) | Resource template | `argus://seeds/{id}` |
| "Argus, apresenta a equipe / a galera X" | Tool | `list_seeds` (filtro `galera`) |
| "Argus, quem é o X?" | Tool | `get_seed` |
| "Argus, chama a galera X" + abrir a mesa | Tool | `convene` |
| Seção VII, vocabulário proibido | Tool | `check_vocabulary` |
| Seção V, hierarquia de impasse | Tool | `resolve_impasse` |
| "Argus, revisa isto" (ARGUS escolhe a equipe) | Prompt | `argus` (`tarefa`, `galera` opcional) |

Tools duplicam parte dos resources de propósito: muitos clientes só expõem
tools ao modelo, e não resources.

## Como os dados são lidos

- A lista de seeds e de galeras vem do **inventário da Seção VIII** do
  `ARGUS.md`, não da GitHub Contents API. Isso evita o limite de 60
  requisições por hora sem token e mantém uma única fonte para "quem pertence
  a qual galera".
- A hierarquia vem da Seção V; o vocabulário global, da Seção VII. O
  vocabulário de cada seed vem do `vocabulary_filter.prohibited` do JSON dela.
- Tudo fica em cache em memória por 10 minutos (`ARGUS_CACHE_TTL_MS`).
- `ARGUS_SEEDS_DIR` aponta para uma pasta local (modo offline ou para testar
  mudanças em seeds antes de publicá-las). `ARGUS_SOURCE_URL` troca a fonte
  (por exemplo, outro branch).

Se o formato dessas seções mudar na fonte, o parser quebra de forma
explícita (erro dizendo qual seção não foi lida), em vez de servir uma lista
parcial.

## Fora do escopo da v0.1

- Arquivamento XDRS (Scribe e Herald escrevendo arquivos): depende de
  `xdrs-core` e de acesso de escrita ao projeto do usuário.
- Escolha automática de equipe pelo servidor: hoje o modelo escolhe pela
  tabela da Seção II, que o prompt `argus` entrega.

## Próximos passos possíveis

1. Publicar no npm (ou como pacote do GitHub) para instalar com uma linha.
2. Tool `route` que aplica a tabela da Seção II a partir de palavras-chave,
   se o modelo errar a convocação com frequência.

## Transporte HTTP remoto

Clientes web (claude.ai, Claude Duet) só aceitam conectores com endereço na
internet, então o servidor ganhou um segundo ponto de entrada,
`src/http.js`, com o transporte Streamable HTTP. O stdio continua igual.

- **Mesmo servidor.** `src/http-server.js` usa o mesmo `createServer` de
  `src/server.js`: tools, resources e prompts não mudam de um transporte para
  o outro.
- **Sem sessão (stateless).** Cada `POST /mcp` cria um servidor MCP e um
  transporte novos, que compartilham a mesma `SeedSource` e o cache dela.
  Nenhuma tool guarda estado entre chamadas, então sessão não traria nada e
  impediria escalar para zero ou rodar mais de uma réplica. `GET` e `DELETE`
  em `/mcp` respondem 405.
- **Sem dependência nova.** O servidor HTTP é o `node:http`; o transporte vem
  do próprio SDK.
- **Acesso.** O conteúdo servido (protocolo e seeds) já é público na fonte e
  todas as tools são só leitura, então o padrão é aberto. Para fechar,
  `ARGUS_ACCESS_KEY` exige uma chave como Bearer ou `?key=`. A forma `?key=`
  existe porque nem todo cliente web deixa configurar cabeçalhos num conector
  personalizado. OAuth fica de fora até haver conteúdo privado.
- **Hospedagem.** O `Dockerfile` serve em `$PORT`, o contrato do Cloud Run e
  do Render. Escalar para zero é aceitável: o cache das seeds é só uma
  otimização, e a primeira chamada depois de ociosa apenas baixa de novo.

