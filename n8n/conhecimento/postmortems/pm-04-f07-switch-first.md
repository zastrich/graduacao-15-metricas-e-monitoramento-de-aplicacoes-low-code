---
id: pm-04-f07-switch-first
titulo: Postmortem 4 — F07 falhava nos casos humano e em_andamento (reading 'json')
tipo: postmortem
causa: dados
workflows: [F07]
severidade: media
defeito: 4
incidente_id: 5
corrigido_em: 2026-11-22
atualizado_em: 2026-12-18
---

# Postmortem 4 — F07 falhava nos casos humano e em_andamento

## Resumo
Nos testes de 22/11/2026, o F07 (Triagem de reclamações v2) falhou no nó "Dados da decisão" com `Cannot read properties of undefined (reading 'json')` (TypeError). A Central de Erros registrou como incidente 5, causa `dados`, com 2 ocorrências.

## Impacto
Reclamações que precisavam de atendimento humano (N2) ou que tinham chamado parecido já aberto não geravam card no Trello, alerta no Discord nem e-mail ao cliente. Só o ramo "resolvido pela IA" funcionava.

## Causa raiz
A expressão do nó lia `$('Switch').first()`. O método `first()` do Switch retorna o primeiro item da **saída 0**; quando a reclamação seguia pela saída 1 ou 2, a saída 0 estava vazia e o resultado era `undefined`.

## Correção
As expressões passaram a referenciar o nó **anterior** ao Switch, que sempre tem o item, em vez do próprio Switch.

## Como reconhecer de novo
`Cannot read properties of undefined (reading 'json')` em um nó que vem depois de um Switch ou IF, falhando só em alguns ramos (as entradas do ramo principal passam). O mesmo defeito apareceu no AV-2 (postmortem 5).
Ação recomendada: correção no fluxo; enquanto isso, as entradas afetadas precisam ser tratadas à mão (runbook `rb-dados`).
