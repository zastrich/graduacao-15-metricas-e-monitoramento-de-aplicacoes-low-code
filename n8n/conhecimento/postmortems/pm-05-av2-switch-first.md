---
id: pm-05-av2-switch-first
titulo: Postmortem 5 — AV-2 mostrava comprovante vazio na lista de espera
tipo: postmortem
causa: dados
workflows: [AV-2]
severidade: media
defeito: 5
corrigido_em: 2026-11-22
atualizado_em: 2026-12-18
---

# Postmortem 5 — AV-2 mostrava comprovante vazio na lista de espera

## Resumo
Nos testes de 22/11/2026, o AV-2 (Aluno: inscrição em atividade) mostrava ao aluno um comprovante sem dados quando a inscrição ia para a lista de espera. A execução terminava com sucesso, sem erro.

## Impacto
O aluno em lista de espera não recebia a confirmação com a atividade, a data e a posição. As inscrições confirmadas funcionavam.

## Causa raiz
Mesmo defeito do postmortem 4 (F07): a montagem do comprovante lia `$('Switch').first()`, que só enxerga a saída 0 do Switch (inscrição confirmada). No ramo "lista de espera", a leitura vinha vazia. Como era só texto de tela, não houve exceção.

## Correção
Referenciar o nó anterior ao Switch, igual ao F07.

## Como reconhecer de novo
Respostas ou e-mails com campos vazios em um ramo específico de um fluxo com Switch, sem erro registrado. Detecção pela reclamação do usuário ou pela checagem do conteúdo da saída do nó, não pela Central de Erros.
Ação recomendada: correção manual no fluxo; avisar os alunos afetados.
