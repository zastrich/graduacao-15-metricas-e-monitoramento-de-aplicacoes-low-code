---
id: rb-limite
titulo: Runbook — limite de requisições (429, rate limit, quota, resource exhausted)
tipo: runbook
causa: limite
workflows: []
severidade: baixa
atualizado_em: 2026-12-18
---

# Runbook — limite de requisições

## Sinais
A Central de Erros (F14-A) classifica como `limite`, severidade baixa, quando a mensagem contém 429, "rate limit", "too many requests", "RESOURCE_EXHAUSTED" ou "quota".
O nível gratuito do Gemini limita requisições por minuto e por dia por modelo. Picos acontecem quando vários formulários chegam juntos ou quando o F01 lê um lote grande de e-mails de uma vez.

## Diagnóstico
1. Contar quantas falhas de `limite` aconteceram na última hora e em quais workflows (`buscar_incidentes`, `metricas_workflow`). Poucas falhas isoladas são normais e passam sozinhas.
2. Se o limite **diário** foi atingido, todas as chamadas do mesmo modelo falham até a virada do dia no fuso do Pacífico (por volta de 4h ou 5h em Brasília).
3. Ver se o fluxo tem retentativa: nós de IA do Trabalho 2 usam "Retry on fail" e modelo reserva; o erro só chega à Central de Erros quando as tentativas se esgotam.

## Ação
* Limite por minuto: esperar alguns minutos e sugerir `reprocessar_execucao` das execuções que falharam (F01, F06 e F07 tratam duplicidade).
* Limite diário ou falhas em série: sugerir `desativar_workflow` apenas para rotinas não urgentes (AV-4, F14-B) para liberar cota aos fluxos de atendimento (F01, F07, F06).
* Melhoria permanente (manual): espalhar agendamentos, reduzir o tamanho do lote, usar o modelo Flash-Lite nos passos simples.

## Quando escalar
Se o limite diário é atingido com frequência, levar ao responsável a decisão de ativar cobrança no projeto do Gemini (ver `rb-saldo`).
