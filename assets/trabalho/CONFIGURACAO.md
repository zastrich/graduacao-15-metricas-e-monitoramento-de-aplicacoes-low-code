# Guia de configuração e execução do Sentinela

Passo a passo para colocar o Sentinela no ar a partir deste repositório. Os workflows são definidos em TypeScript (`scripts/02-trabalho-tecnico/n8n/workflows/`), gerados como JSON (`n8n/workflows/`) e publicados pela API do n8n. Nenhuma chave fica no código nem nos JSONs: os segredos ficam em `scripts/.env` (fora do Git) e no cofre de credenciais do n8n.

Todos os comandos rodam dentro de `scripts/`.

## 0. Conferir o estado a qualquer momento

```bash
npm run n8n:credenciais -- --status   # credenciais criadas e variáveis que faltam no .env
npm run n8n:verificar                 # por workflow: credenciais, variáveis e dependências pendentes
npm run n8n:status                    # o que está publicado e ativo na instância
npm run test:n8n                      # testes de unidade das regras (não precisa da instância)
npm run n8n:validar                   # gera os JSONs e valida com o @n8n/workflow-sdk
```

## 1. Pré-requisitos

| Item | Versão / observação |
|---|---|
| Node.js | 22 ou superior (testado com 24.19) |
| n8n | 2.43.8, instalado no projeto por `npm run n8n:install` (`n8n/instancia/`) |
| Supabase | projeto Postgres com a extensão `pgvector` (habilitada pelo `002-kb-vetorial.sql`) |
| Gemini | chave do AI Studio em projeto **com faturamento** |
| Telegram | um bot (@BotFather) e o chat do plantão |
| cloudflared | versão portátil em `n8n/tunel/cloudflared.exe` (fora do Git), para o Telegram alcançar o n8n local |

## 2. Instalar e subir o n8n

```bash
cd scripts
npm install
npm run n8n:install
npm run n8n:start:tunel     # n8n em http://localhost:5678 + túnel HTTPS público (em outro terminal)
```

* `start:tunel` abre um *quick tunnel* do cloudflared, grava a URL em `n8n/tunel/url.txt` e inicia o n8n com `WEBHOOK_URL` apontando para ela. Sem túnel (`npm run n8n:start`), tudo funciona menos os gatilhos do Telegram (bot e aprovações).
* A URL do túnel muda a cada início, e o n8n não atualiza sozinho o webhook do Telegram de um workflow já ativo. Por isso o `start:tunel` roda, quando o n8n fica pronto, o `registrar-telegram.ts`, que reativa o S04 e confere a URL. Uso manual: `npm run n8n:registrar-telegram`.
* O `ambiente.env` da instância define `NODE_OPTIONS=--dns-result-order=ipv4first`, porque o IPv6 até o Telegram não respondia na rede de testes.
* Crie a conta *owner* no primeiro acesso e gere a chave em **Settings → n8n API** (`N8N_API_KEY`). Teste: `npm run n8n:ping`.

## 3. Variáveis de ambiente

Copie `scripts/.env.example` para `scripts/.env` e preencha. O modelo tem um comentário em cada variável.

| Variável | Uso | Onde obter |
|---|---|---|
| `N8N_URL`, `N8N_API_KEY` | publicação e ferramentas MCP que leem execuções | `http://localhost:5678`; Settings → n8n API |
| `GEMINI_API_KEY` | agente (`gemini-3.5-flash-lite`, reserva `gemini-3.5-flash`), juiz do S07 e embeddings (`gemini-embedding-001`) | AI Studio → API keys. Restrinja a chave à *Generative Language API* e crie alerta de orçamento. Teste: `npm run n8n:testar-gemini` |
| `SUPABASE_DB_URL` | logs, incidentes, base vetorial, interações, pedidos e avaliações | Supabase → Connect → *Session pooler* (porta 5432, IPv4) |
| `TELEGRAM_BOT_TOKEN` | bot, alertas e aprovações | @BotFather → `/newbot` |
| `TELEGRAM_CHAT_ID` | chat do plantão; também é a **allowlist** do bot e de quem aprova | mande uma mensagem ao bot e veja `getUpdates` |
| `DISCORD_WEBHOOK_URL` | relatório diário de erros do F14-B (herdado do trabalho 2) | canal → Integrações → Webhooks |
| `SENTINELA_TOKEN` | Bearer dos webhooks do Sentinela e do servidor MCP | `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `SENTINELA_PAINEL_SENHA` | senha do painel HTML (usuário `sentinela`, Basic Auth) | gere como o token acima |
| `KB_DIR` | pasta lida pelo S01 | caminho absoluto de `n8n/conhecimento`, com barras `/` |
| `GROQ_API_KEY`, `GOOGLE_OAUTH_*` | opcionais, herdados do trabalho 2 | — |

## 4. Credenciais no n8n

```bash
npm run n8n:credenciais
```

Cria (ou atualiza) as credenciais a partir do `.env`. Os IDs ficam em `scripts/02-trabalho-tecnico/n8n/.credenciais.json` (fora do Git).

| Credencial | Tipo | Usada por |
|---|---|---|
| Gemini (faturamento) | `googlePalmApi` | agente (S04-AG), juiz (S07), embeddings (S01 e `buscar_conhecimento`) |
| Supabase Postgres | `postgres` | todas as consultas, PGVector Store, memória do agente |
| Telegram Bot | `telegramApi` | S03, S04, S05, S06, S07, F14-A |
| n8n API (local) | `n8nApi` | S02-OPS (leitura de execuções), S05 (retry e desativação), S06-COL |
| Sentinela (token interno) | `httpHeaderAuth` | webhooks protegidos e servidor MCP (Bearer) |
| Sentinela (painel) | `httpBasicAuth` | `GET /webhook/sentinela/painel` |

## 5. Banco de dados

```bash
npm run n8n:sql
```

Aplica em ordem os arquivos de `n8n/sql/` e confere as tabelas:

| Arquivo | Conteúdo |
|---|---|
| `001-schema.sql` | `execucoes_log`, `incidentes`, `relatorios_erros` (base do trabalho 2) |
| `002-kb-vetorial.sql` | `pgvector` e `kb_documentos` (3072 dimensões) |
| `003-agente-supervisao.sql` | `agente_interacoes`, `acoes_aprovacao` (um pedido pendente por ação e alvo) |
| `004-agente-interacoes-ajustes.sql` | origem `api`, confiança numérica, saída completa |
| `005-falhas-simuladas.sql` | `falhas_simuladas` e `demo_processar()` (workflows de demonstração) |
| `006-metricas.sql` | `avaliacoes` e a função `sentinela_metricas(horas, preço entrada, preço saída)` |
| `007-pedido-por-incidente.sql` | um pedido pendente por ação e incidente |

Todas as tabelas têm RLS ligado. O n8n acessa pelo usuário do pooler.

## 6. Publicar os workflows

```bash
npm run n8n:publicar                 # gera, valida e publica todos (idempotente)
npm run n8n:publicar -- S05 S02-OPS  # só os indicados
```

* A publicação segue a ordem de dependência (um sub-workflow é publicado antes de quem o chama), resolvendo os marcadores `@@WF:`, `@@CRED:` e `@@CFG:`.
* Os IDs ficam em `scripts/02-trabalho-tecnico/n8n/.estado.json` e no manifesto `n8n/workflows/manifesto.json`.
* **Regras compartilhadas:** os Code nodes embutem as regras de `regras/*.ts` no momento da geração. Quando uma regra compartilhada muda (por exemplo, a allowlist `SIGLAS_PERMITIDAS`), republique **todos** os workflows que a usam: F14-A, S02-OPS e S05. Na dúvida, rode `npm run n8n:publicar` sem argumentos.

## 7. Indexar a base de conhecimento

Com o S01 publicado:

```bash
curl -X POST "http://localhost:5678/webhook/sentinela/indexar" -H "Authorization: Bearer $SENTINELA_TOKEN"
npm run n8n:verificar-kb     # 5 perguntas de controle; o documento esperado deve vir no top 3
```

O S01 também roda todo dia e só reindexa os documentos cujo hash mudou. A base fica em `n8n/conhecimento/`: 6 runbooks e 9 postmortems.

## 8. Usar

| Ponto de entrada | Como |
|---|---|
| Bot no Telegram | pergunta livre ou `/status`, `/incidentes`, `/metricas`. Só o `TELEGRAM_CHAT_ID` é atendido, até 5 perguntas por minuto |
| API do agente | `POST /webhook/sentinela/perguntar` com Bearer e `{"pergunta": "..."}` |
| Diagnóstico | automático, quando o F14-A registra um incidente novo (ou quando ele chega a 3 ocorrências); manual em `POST /webhook/sentinela/diagnosticar` com `{"incidente_id": N}` |
| Aprovação | botões ✅ / ❌ no Telegram. O pedido expira em 4 h |
| Servidor MCP | `https://<host>/mcp/sentinela/ops` com Bearer. Teste: `npm run n8n:testar-mcp -- --pedido` |
| Métricas (JSON) | `POST /webhook/sentinela/metricas` com Bearer; `{"resumo": true}` também envia o resumo ao Telegram |
| Painel | abra `http://localhost:5678/webhook/sentinela/painel` no navegador (usuário `sentinela`) |
| Avaliação | `POST /webhook/sentinela/avaliar` com `{"ids": ["b01","s01"]}`; a rodada completa roda toda segunda às 07:00 |

Para conectar o Claude Desktop ao servidor MCP, use um cliente com cabeçalho de autorização (por exemplo `mcp-remote` com `--header "Authorization: Bearer <token>"`) apontando para a URL do túnel.

## 9. Testar

```bash
npm run test:n8n                                  # 89 testes de unidade
npm run n8n:falhas -- listar                      # falhas simuladas (todas devem estar desligadas)
npm run n8n:falhas -- disparar timeout 3          # 3 falhas de timeout no DEMO
npm run n8n:falhas -- disparar credencial 3 --alvo estoque
npm run n8n:e2e-sentinela                         # os 6 cenários, com aprovação real no Telegram
npm run n8n:e2e-sentinela -- --so 3,4,5,6         # só os cenários sem aprovação
```

O e2e confere que nada é executado antes da decisão humana, espera a aprovação (padrão 15 min, ajustável com `--minutos`) e restaura o ambiente no final: reativa o DEMO-EST e desliga as falhas.

## 10. Prints

```bash
npm run n8n:capturar-painel                       # painel claro e escuro (assets/prints/s06-painel-*.png)
npx tsx 04-video-pitch/video/abrir-logins.mts     # navegador com perfil próprio; login manual no n8n e no Telegram
npm run n8n:capturar-prints                       # canvas das execuções (assets/prints/exec-*.png)
npm run n8n:capturar-prints -- --telegram nome    # print da conversa aberta no Telegram Web
```

Os prints de execução mostram só o canvas, sem o painel de dados: os dados salvos de webhooks guardam os cabeçalhos da requisição, inclusive o Bearer.

## 11. Problemas conhecidos

| Sintoma | Causa e solução |
|---|---|
| Webhook responde HTTP 500 vazio | com `responseMode: lastNode`, toda saída de If precisa de um nó |
| Ação aprovada falha com "fora da lista permitida" | o workflow publicado tem a regra antiga; republique F14-A, S02-OPS e S05 |
| Bot ou botões de aprovação não respondem | o webhook aponta para um túnel antigo: rode `npm run n8n:registrar-telegram`; se o túnel caiu, reinicie com `npm run n8n:start:tunel` |
| `avaliar` com 15 perguntas estoura o tempo do cliente | passa de 300 s (limite do `fetch` do Node); a rodada continua no n8n e o resultado fica em `avaliacoes` |
| Gemini recusa o schema da saída estruturada | tipos em lista (`["string","null"]`) não são aceitos com o agente; use `schemaGemini()` de `lib/nos.ts` |
