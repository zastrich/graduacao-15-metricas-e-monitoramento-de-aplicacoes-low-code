---
id: pm-01-f01-paired-item
titulo: Postmortem 1 — F01 perdia e-mails com "paired item unavailable"
tipo: postmortem
causa: dados
workflows: [F01]
severidade: media
defeito: 1
incidente_id: 4
corrigido_em: 2026-11-22
atualizado_em: 2026-12-18
---

# Postmortem 1 — F01 perdia e-mails com "paired item unavailable"

## Resumo
Nos testes de 22/11/2026, o F01 (Triagem de e-mails de suporte) falhou no nó "Validar saída da IA" com a mensagem `Paired item data for item from node 'Classificar e resumir' is unavailable. Ensure 'Classificar e resumir' is providing the required output.` A Central de Erros registrou como incidente 4, causa `dados`, severidade média.

## Impacto
Os e-mails do lote já tinham sido marcados como vistos pelo Gmail Trigger quando a execução falhou. Resultado: e-mails de suporte ficaram sem categoria, sem tarefa no Notion e sem resposta, e não seriam lidos de novo automaticamente.

## Causa raiz
O nó de IA "Classificar e resumir" tinha a opção de **saída de erro separada** (`onError: continueErrorOutput`). Em lotes com mais de um e-mail, os itens que saem pela saída de erro perdem o vínculo (pairing) com o item de origem, e as expressões `$('Nó').item` dos nós seguintes deixam de encontrar o e-mail correspondente.

## Correção
A função `cadeiaIA` ganhou a opção `erroNaSaida: false`: a falha da IA continua no fluxo normal e é tratada no mesmo nó de validação, que marca o e-mail como "falha da IA" em vez de quebrar a execução.

## Como reconhecer de novo
Mensagem com "Paired item data ... is unavailable" em qualquer workflow que processa lotes (F01, AV-4) logo depois de um nó com saída de erro, Switch ou Merge. Repete a cada lote com mais de um item; execuções com um item só costumam passar.
Ação recomendada: não reprocessar antes de corrigir o fluxo; se o fluxo marca entradas como lidas, sugerir desativar o workflow até a correção (runbook `rb-dados`).
