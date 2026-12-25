---
id: rb-dados
titulo: Runbook — dados inválidos ou erro de lógica do fluxo (validation, undefined, JSON, paired item)
tipo: runbook
causa: dados
workflows: []
severidade: media
atualizado_em: 2026-12-18
---

# Runbook — dados inválidos ou erro de lógica do fluxo

## Sinais
A Central de Erros (F14-A) classifica como `dados`, severidade média, quando a mensagem contém "validation", "invalid", "required", "missing", "cannot read properties", "undefined", "JSON", "parse", "schema" ou "expected".
Essa causa junta dois problemas diferentes:
* **Entrada ruim**: formulário com campo faltando, arquivo em formato errado, resposta da IA fora do formato esperado. Afeta uma execução, a próxima funciona.
* **Defeito no fluxo**: expressão que lê o nó errado, pareamento de itens quebrado, schema rígido demais. Falha **sempre** que o caminho é percorrido e se repete a cada entrada parecida.

## Mensagens conhecidas e o que significam
* `Paired item data for item from node '...' is unavailable`: um nó com saída de erro separada (ou que muda a quantidade de itens) quebrou o pareamento; expressões `$('Nó')` depois dele não acham o item de origem. Visto no F01 (incidente 4, defeito 1).
* `Cannot read properties of undefined (reading 'json')`: expressão `$('Switch').first()` ou `.item` lendo uma saída do Switch que não executou; `first()` só lê a saída 0. Visto no F07 (incidente 5, defeito 4) e no AV-2 (defeito 5).
* Parser de saída estruturada recusando `null`: o JSON Schema inferido é estrito demais para a resposta da IA (defeito 2, F01).

## Diagnóstico
1. Abrir a execução (`detalhar_execucao`) e ver o nó e a entrada que ele recebeu.
2. Ver quantas vezes a mesma assinatura se repetiu (`buscar_incidentes`, campo `ocorrencias`). Repetição com entradas diferentes = defeito no fluxo.
3. Procurar postmortem parecido pela mensagem: os defeitos 1, 2, 4 e 5 têm mensagens quase iguais às atuais.

## Ação
* Entrada ruim: nenhuma ação automática; o fluxo deveria recusar com mensagem ao usuário. Registrar como melhoria de validação.
* Defeito no fluxo: a correção é no código do workflow (TypeScript em `scripts/02-trabalho-tecnico/n8n/workflows/`), feita por uma pessoa. Se o defeito faz o fluxo perder entradas (ex.: e-mails já marcados como vistos no F01), sugerir `desativar_workflow` até corrigir.
* **Não reprocessar** antes da correção: a execução vai falhar de novo no mesmo ponto.

## Quando escalar
Sempre que for defeito no fluxo, abrir tarefa para quem mantém o workflow, com o ID da execução e o postmortem parecido.
