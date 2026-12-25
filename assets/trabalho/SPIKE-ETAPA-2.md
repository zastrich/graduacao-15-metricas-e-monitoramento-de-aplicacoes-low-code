# Spike técnico (etapa 2): resultados

> Data: 13/12/2026 · Instância: n8n 2.43.8 local (copiada do trabalho 2)
> Scripts: `scripts/02-trabalho-tecnico/n8n/spike-rag.ts`, `spike-mcp.ts`, `spike-telegram.ts`

## Resumo

| Item da proposta | Resultado | Decisão |
|---|---|---|
| MCP Server Trigger | ✅ Funciona (v2.1, transporte HTTP Streamable em `/mcp/<path>`) | Usar no S02, com autenticação Bearer |
| MCP Client Tool | ✅ Funciona (v1.4). O AI Agent chamou a ferramenta do servidor e citou a fonte (~12 s) | Usar no S03/S04 |
| Cliente MCP externo | ✅ O SDK oficial (`@modelcontextprotocol/sdk` 1.31) listou e chamou a ferramenta do n8n | Mostrar no vídeo (bônus) |
| AI Agent | ✅ v3.1 com Gemini `gemini-3.5-flash-lite` | Usar |
| Embeddings Gemini | ✅ `gemini-embedding-001`, 3072 dimensões (768 via API com `outputDimensionality`, mas o nó do n8n não expõe essa opção) | Usar 3072 no nó; base pequena dispensa índice |
| Base vetorial | ⚠️ O nó **Supabase Vector Store** exige credencial `supabaseApi` (URL + service key), que nenhum `.env` tem | Usar o nó **Postgres PGVector Store**, com a credencial Postgres já existente (mesmo banco Supabase) |
| Supabase | ✅ Restaurado pelo usuário em 14/12/2026; conexão OK, tabelas do Trabalho 2 preservadas (48 logs, 4 incidentes); pgvector 0.8.2 disponível, ainda não instalado | — |
| Telegram Trigger | ⚠️ Exige webhook HTTPS público; a instância é `http://localhost` | Túnel HTTPS (ver abaixo) |
| Aprovação humana no Telegram (Send and Wait) | ⚠️ Modo link: o Telegram recusa botão com URL `localhost` (`Wrong HTTP URL`). Modo aprovação no chat: usa `callback_data`, que chega pelo webhook do bot | Mesmo túnel resolve os dois modos |
| Memória do agente | ✅ Postgres Chat Memory usa a credencial Postgres | Usar (depende do Supabase restaurado) |
| Aprovação de ferramenta no próprio Agent | Não encontrado nesta versão | Aprovação fica no S05 (Send and Wait) |

## Túnel HTTPS para o Telegram

Opção recomendada: **Cloudflare Tunnel em modo rápido** (`cloudflared tunnel --url http://localhost:5678`): gratuito, sem conta, gera uma URL `https://*.trycloudflare.com`.

* Definir `N8N_WEBHOOK_URL` (e `WEBHOOK_URL`) no `n8n/instancia/ambiente.env` com a URL do túnel antes de subir o n8n.
* A URL muda a cada execução do túnel; ao reativar o workflow, o Telegram Trigger registra o webhook de novo.
* Com o túnel, o servidor MCP também fica público: **autenticação Bearer obrigatória** no MCP Server Trigger, e *allowlist* de `chat_id` no bot.
* Alternativa sem túnel: ler o bot por *polling* (`getUpdates` num Schedule) e aprovar por comando de texto. Funciona, mas perde o Telegram Trigger e os botões nativos.

### Teste do túnel (14/12/2026)

* `cloudflared` 2026.12.0 **portátil** em `n8n/tunel/cloudflared.exe` (fora do Git). O instalador MSI exigia administrador e foi descartado. SHA-256 conferido com o publicado na release oficial: `d0e5ea55…82bcba`.
* `cloudflared tunnel --no-autoupdate --url http://localhost:5678` registrou o túnel (borda `gru22`) e gerou uma URL `https://*.trycloudflare.com`.
* Pela URL pública: `/healthz` → **200**; `/api/v1/workflows` sem chave → **401** (API continua protegida).
* Detalhe: o DNS local demora alguns minutos para conhecer o subdomínio novo (o DNS público 1.1.1.1 já resolve). Para o Telegram isso não importa; para testes locais, usar `curl --resolve`.
* Túnel desligado após o teste: enquanto ele está no ar, os formulários dos workflows ativos ficam públicos. Subir só durante o uso do bot.

## Pendências para a etapa 3

1. ~~Restaurar o projeto Supabase~~ — feito em 14/12/2026.
2. ~~Instalar o `cloudflared` e integrá-lo ao `n8n-local.ts`~~ — feito em 14/12/2026. `npm run n8n:start:tunel` abre o túnel, lê a URL no log do cloudflared, grava em `n8n/tunel/url.txt` e inicia o n8n com `WEBHOOK_URL` apontando para ela. Testado: healthz 200 e API sem chave 401 pelo túnel; `/rest/settings` já devolve URLs com o domínio do túnel. Encerrar com Ctrl+C no terminal (no Windows, matar só o processo pai deixa n8n e cloudflared órfãos).
3. ~~Habilitar a extensão `vector` e criar `kb_documentos`~~ — feito em 14/12/2026 com [`n8n/sql/002-kb-vetorial.sql`](../../n8n/sql/002-kb-vetorial.sql) (`npm run n8n:sql`). pgvector 0.8.2 no schema `extensions`, coluna `embedding vector(3072)`, sem índice ANN (HNSW/IVFFlat limitam a 2000 dimensões; a busca exata basta para poucas centenas de trechos). `npm run n8n:verificar-kb` insere dois runbooks de teste numa transação desfeita e confirma a ordenação por similaridade (0,679 para o runbook certo contra 0,606, em 827 ms).
