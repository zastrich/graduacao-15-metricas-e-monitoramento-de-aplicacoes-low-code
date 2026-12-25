# Base de conhecimento do Sentinela

Textos que o S01 indexa na tabela `kb_documentos` (pgvector) para o agente consultar via RAG.

| Pasta | Tipo (`metadata.tipo`) | Conteúdo |
|---|---|---|
| `runbooks/` | `runbook` | Um por causa da Central de Erros (`classificar()` em `regras/classificar-erro.ts`), menos `outro`: sinais, diagnóstico, ações e quando escalar |
| `postmortems/` | `postmortem` | Um por defeito encontrado nos testes do Trabalho 2 (`EVIDENCIAS-TESTES.md`), com sintoma, causa raiz, correção e como reconhecer de novo |

Fontes de arquitetura (READMEs e planejamento dos trabalhos 1 e 2) entram depois, com `tipo: arquitetura`.

## Como indexar

O workflow **[S01] Indexar base de conhecimento** (`scripts/02-trabalho-tecnico/n8n/workflows/s01.ts`) lê `runbooks/*.md` e `postmortems/*.md`, divide por seção, gera embeddings `gemini-embedding-001` e grava em `kb_documentos`. Roda todo dia às 06:00, pelo botão manual no n8n ou por webhook:

```powershell
# a partir de scripts/, com o n8n rodando (o token fica em scripts/.env)
$t = (Select-String -Path .env -Pattern '^SENTINELA_TOKEN=(.*)$').Matches[0].Groups[1].Value
Invoke-RestMethod -Method Post -Uri http://localhost:5678/webhook/sentinela/indexar -Headers @{ Authorization = "Bearer $t" }
```

* É incremental: compara o hash de cada documento com o gravado e só regrava o que mudou; documentos apagados do disco saem da base. Corpo `{"forcar": true}` reindexa tudo.
* O n8n só pode ler esta pasta: o launcher (`n8n-local.ts`) fixa `N8N_RESTRICT_FILE_ACCESS_TO` nela. O caminho usado pelo S01 vem de `KB_DIR` em `scripts/.env`.
* Conferência da busca: `npm run n8n:verificar-kb` (perguntas de exemplo e os 3 trechos mais próximos).

## Formato de cada arquivo

Markdown com cabeçalho YAML. O S01 lê o cabeçalho como metadados e divide o corpo nas seções `##`.
Cada seção vira um trecho com o título do documento como prefixo, por isso cada seção precisa fazer sentido sozinha (repete o nome do workflow, da causa e da mensagem de erro em vez de "ver acima").

```yaml
---
id: rb-credencial            # único; vira metadata.documento_id e é o nome citado nas respostas
titulo: Runbook — falha de credencial
tipo: runbook                # runbook | postmortem | arquitetura
causa: credencial            # credencial | saldo | limite | timeout | indisponibilidade | dados | outro
workflows: [F01, F06]        # siglas dos workflows monitorados envolvidos (vazio = todos)
severidade: alta             # severidade padrão da Central de Erros para a causa
atualizado_em: 2026-12-18
---
```

Postmortems acrescentam `defeito` (número na tabela do Trabalho 2), `incidente_id` (linha de `incidentes`, quando a Central de Erros registrou) e `corrigido_em`.

## Workflows monitorados (siglas usadas nos textos)

| Sigla | Nome na instância | Gatilho | Serviços |
|---|---|---|---|
| F01 | [F01] Triagem de e-mails de suporte | Gmail Trigger | Gmail, Gemini, Notion, Telegram |
| F06 | [F06] Reembolso com leitura de nota fiscal | Form Trigger | Gemini, Google Sheets, Drive, Gmail |
| F07 | [F07] Triagem de reclamações v2 | Form Trigger | Supabase (Postgres), Trello, Gemini, Discord, Gmail |
| F07-SLA | [F07-SLA] Alerta de SLA do N2 | Agendamento | Trello, Discord |
| AV-1 | [AV-1] Voluntário: cadastrar atividade | Form Trigger | Gemini, Groq, Sheets, Apps Script, Gmail |
| AV-1R | [AV-1R] Coordenação: revisar atividade | Sub-workflow | Gmail, Apps Script |
| AV-2 | [AV-2] Aluno: inscrição em atividade | Form Trigger | Sheets, Gemini, Apps Script, Gmail |
| AV-3 | [AV-3] Voluntário: encerrar turma e certificado | Form Trigger | Sheets, Gemini, Apps Script, Gmail |
| AV-4 | [AV-4] Rotina diária da agenda | Agendamento | Apps Script, Sheets, Gmail, Gemini, Groq |
| F14-A | [F14-A] Central de erros | Error Trigger | Supabase, Telegram, Discord |
| F14-B | [F14-B] Relatório diário de erros | Agendamento | Supabase, Gemini, Discord |

## Ações que o agente pode sugerir

O agente só **propõe**. A execução passa pelo S05, com aprovação humana no Telegram:

* `reprocessar_execucao`: reexecuta uma execução com falha (só faz sentido quando a causa já foi removida e o fluxo é idempotente).
* `desativar_workflow`: desativa um workflow que está falhando em série, até a correção.
* `nenhuma`: só orientação; a correção é manual (credencial, configuração, código).
