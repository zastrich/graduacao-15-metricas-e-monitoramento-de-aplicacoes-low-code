---
id: pm-06-av2-lista-espera
titulo: Postmortem 6 — AV-2 não oferecia turmas lotadas (lista de espera inalcançável)
tipo: postmortem
causa: outro
workflows: [AV-2]
severidade: baixa
defeito: 6
corrigido_em: 2026-11-22
atualizado_em: 2026-12-18
---

# Postmortem 6 — AV-2 não oferecia turmas lotadas

## Resumo
Nos testes de 22/11/2026, o AV-2 (Aluno: inscrição em atividade) só listava atividades com status `aberta`. Quando a turma lotava, ela sumia do formulário e a lista de espera, já implementada, nunca era usada.

## Impacto
Alunos interessados em turmas cheias não conseguiam entrar na lista de espera. Nenhum erro: o fluxo funcionava, só faltava uma regra de negócio.

## Causa raiz
O filtro da consulta à planilha "Agenda Voluntária" considerava apenas `aberta`.

## Correção
O AV-2 passou a ler também atividades `lotada` e mostra o rótulo "lotada: lista de espera".

## Como reconhecer de novo
Falha de regra de negócio, invisível para a Central de Erros: aparece como **indicador zerado** (nenhuma entrada em lista de espera mesmo com turmas lotadas) ou como reclamação de usuário.
Ação recomendada: nenhuma ação automática; abrir tarefa para revisar a regra no fluxo.
