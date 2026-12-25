---
id: rb-credencial
titulo: Runbook — falha de credencial (401/403, chave inválida, token expirado)
tipo: runbook
causa: credencial
workflows: []
severidade: alta
atualizado_em: 2026-12-18
---

# Runbook — falha de credencial

## Sinais
A Central de Erros (F14-A) classifica como `credencial`, severidade alta, quando a mensagem do erro contém 401, 403, "unauthorized", "forbidden", "invalid api key", "API key not valid", "invalid_grant", "token expired", "credential" ou "permission".
Exemplos reais de mensagem: `401 Unauthorized`, `API key not valid. Please pass a valid API key.` (Gemini), `invalid_grant` (Google OAuth: Gmail, Sheets, Drive), `403 Forbidden` (Notion sem acesso à página).
Uma falha de credencial costuma afetar **todos** os workflows que usam a mesma credencial ao mesmo tempo: se F01, F06 e AV-2 falham juntos no nó do Gemini, o problema é a chave, não o fluxo.

## Credenciais por serviço
* Gemini (`googlePalmApi`): nós de IA de F01, F06, F07, AV-1, AV-2, AV-3, AV-4 e F14-B. Chave de API do Google AI Studio.
* Google OAuth2 (Gmail, Sheets, Drive): F01, F06, F07, AV-1 a AV-4. O token de atualização expira se o app OAuth estiver em modo "teste" (7 dias) ou se a senha da conta mudar.
* Notion (`notionApi`): F01. A integração precisa estar compartilhada com o banco "Suporte".
* Trello (`trelloApi`): F07 e F07-SLA. Chave e token do Trello.
* Telegram (`telegramApi`) e Discord (webhook): alertas do F01, F07, F14-A e F14-B.
* Supabase (`postgres`): F07, F14-A, F14-B e o próprio Sentinela. A senha do banco fica na string de conexão.

## Diagnóstico
1. Ver o nó que falhou (`detalhar_execucao`) e qual credencial ele usa.
2. Conferir se outros workflows com a mesma credencial também falharam nas últimas horas (`buscar_incidentes` com causa `credencial`, `listar_execucoes` com status erro).
3. Se só um workflow falha e os outros com a mesma credencial funcionam, suspeitar de permissão específica (página do Notion não compartilhada, planilha movida, escopo OAuth faltando) e não da chave.
4. Atenção ao falso positivo: um **formulário** do n8n que responde 401 a um script não é credencial vencida. É a proteção `ignoreBots` do Form Trigger rejeitando o User-Agent (ver postmortem do defeito 8).

## Ação
* A correção é sempre manual: renovar a chave ou reconectar a conta OAuth em **Credentials** no n8n. O agente não troca credenciais.
* Se o workflow tem gatilho frequente (Gmail Trigger do F01, formulários muito usados) e continua falhando em série, sugerir `desativar_workflow` até a credencial ser renovada, para não acumular incidentes nem perder entradas. No F01 a desativação é segura: os e-mails continuam na caixa e são lidos quando o fluxo voltar.
* Depois de renovar, sugerir `reprocessar_execucao` só para execuções de fluxos idempotentes (F01 tem chave por conversa; F06 e F07 recusam duplicados).

## Quando escalar
Escalar para o responsável pela conta do serviço (dono do projeto no Google Cloud, administrador do Notion/Trello) quando a credencial foi revogada, o app OAuth exige verificação ou a cobrança foi suspensa. Credencial que falha por saldo é outro runbook (`rb-saldo`).
