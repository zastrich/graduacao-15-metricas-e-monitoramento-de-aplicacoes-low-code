---
id: pm-09-f06-sheets-concorrencia
titulo: Postmortem 9 — F06 perdeu uma linha da planilha com pedidos simultâneos
tipo: postmortem
causa: dados
workflows: [F06]
severidade: alta
defeito: 9
corrigido_em: 2026-11-23
atualizado_em: 2026-12-18
---

# Postmortem 9 — F06 perdeu uma linha da planilha com pedidos simultâneos

## Resumo
Nos testes de 22/11/2026, dois pedidos do F06 (Reembolso com leitura de nota fiscal) terminaram no mesmo segundo. O pedido da execução 168 foi aprovado e o colaborador recebeu o e-mail, mas **a linha não apareceu na planilha** de reembolsos.

## Impacto
Perda silenciosa de registro: reembolso aprovado sem rastro na planilha usada para pagamento. As duas execuções terminaram com sucesso; nenhum erro chegou à Central de Erros.

## Causa raiz
Sem a opção `useAppend`, o nó Google Sheets "Append" primeiro descobre a próxima linha vazia e depois escreve nela. As duas execuções descobriram a mesma linha vazia e uma sobrescreveu a outra (condição de corrida).

## Correção
`sheetsAnexar` passou a usar a API de append do Google (`useAppend: true`), que é atômica. Teste com 3 pedidos simultâneos gerou 3 linhas.

## Como reconhecer de novo
Divergência entre contagens: execuções com sucesso do F06 (ou e-mails de aprovação enviados) maior que o número de linhas novas na planilha no mesmo período. Ocorre em picos de uso, quando execuções terminam ao mesmo tempo. Vale para qualquer fluxo que grava em planilha (AV-1, AV-2, AV-3).
Ação recomendada: conferir a reconciliação execuções × linhas; não reprocessar sem checar duplicidade, porque o e-mail ao colaborador já foi enviado.
