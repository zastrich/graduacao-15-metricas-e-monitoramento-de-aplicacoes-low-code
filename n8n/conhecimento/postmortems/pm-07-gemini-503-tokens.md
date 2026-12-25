---
id: pm-07-gemini-503-tokens
titulo: Postmortem 7 — F06 e F14-B com IA indisponível (503) e respostas cortadas
tipo: postmortem
causa: indisponibilidade
workflows: [F06, F14-B]
severidade: media
defeito: 7
corrigido_em: 2026-11-22
atualizado_em: 2026-12-18
---

# Postmortem 7 — F06 e F14-B com IA indisponível (503) e respostas cortadas

## Resumo
Nos testes de 22/11/2026, o modelo `gemini-3.8-flash` respondia **503 (model overloaded)** com frequência no F06 (Reembolso com leitura de nota fiscal) e no F14-B (Relatório diário de erros). Quando respondia, o texto às vezes vinha cortado no meio.

## Impacto
Leituras de nota fiscal falhavam e o F14-B só gerou a análise porque o modelo reserva respondeu. Respostas cortadas quebravam o JSON esperado pelo parser.

## Causa raiz
Dois problemas juntos:
* O modelo `gemini-3.8-flash` estava sobrecarregado no período (indisponibilidade do provedor, não da credencial).
* Modelos com raciocínio gastam parte do limite de tokens "pensando". Com limite de 800 tokens de saída, sobrava pouco para a resposta, que era truncada.

## Correção
Modelo "flash" trocado para `gemini-3.5-flash` (estável) e limite de saída aumentado para 4096 tokens.

## Como reconhecer de novo
* 503 / "overloaded" concentrado em um único modelo, enquanto outro modelo do mesmo provedor responde: trocar de modelo resolve.
* JSON inválido ou texto terminando no meio da frase, com `finishReason: MAX_TOKENS`: limite de tokens baixo para modelo com raciocínio.
Ação recomendada: runbook `rb-indisponibilidade`; reprocessar depois que o modelo estiver respondendo.
