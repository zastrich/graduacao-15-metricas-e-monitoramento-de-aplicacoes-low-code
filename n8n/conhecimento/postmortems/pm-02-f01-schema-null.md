---
id: pm-02-f01-schema-null
titulo: Postmortem 2 — parser da IA recusava "produto": null no F01
tipo: postmortem
causa: dados
workflows: [F01]
severidade: media
defeito: 2
corrigido_em: 2026-11-22
atualizado_em: 2026-12-18
---

# Postmortem 2 — parser da IA recusava "produto": null no F01

## Resumo
Nos testes de 22/11/2026, o Structured Output Parser do F01 (Triagem de e-mails de suporte) rejeitava respostas válidas da IA quando o e-mail não citava produto e o modelo devolvia `"produto": null`. A execução seguia como "falha da IA" mesmo com a classificação correta.

## Impacto
E-mails simples (dúvidas gerais, spam) eram tratados como falha de classificação e iam para revisão manual, sem prioridade nem resposta automática.

## Causa raiz
O parser estava no modo "fromJson", que **infere o JSON Schema a partir de um exemplo**. O exemplo tinha `produto` como texto, então o schema exigia string e recusava `null`.

## Correção
A função `parserJson` passou a gerar um JSON Schema manual e tolerante (`schemaTolerante`): todo campo aceita o tipo do exemplo **ou** `null`.

## Como reconhecer de novo
Erro de validação do parser ("does not match schema", "expected string, received null") em nós de IA com saída estruturada (F01, F06, F07, AV-1). A IA respondeu certo, mas o formato esperado é rígido demais.
Ação recomendada: correção no código do workflow; reprocessar só depois (runbook `rb-dados`).
