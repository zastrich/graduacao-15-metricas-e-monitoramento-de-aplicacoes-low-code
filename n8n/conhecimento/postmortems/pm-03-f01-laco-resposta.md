---
id: pm-03-f01-laco-resposta
titulo: Postmortem 3 — F01 em laço com a própria resposta automática
tipo: postmortem
causa: outro
workflows: [F01]
severidade: alta
defeito: 3
corrigido_em: 2026-11-22
atualizado_em: 2026-12-18
---

# Postmortem 3 — F01 em laço com a própria resposta automática

## Resumo
Nos testes de 22/11/2026, o F01 (Triagem de e-mails de suporte) entrou em laço: a resposta automática enviada ao cliente voltava para a caixa monitorada, era lida como um novo e-mail de suporte, gerava outra resposta, e assim por diante.

## Impacto
Várias execuções seguidas do F01 com sucesso, páginas repetidas no banco Notion "Suporte" (11 páginas ficaram com repetições) e consumo de cota do Gemini. **Não gerou erro**: a Central de Erros não viu nada, porque cada execução terminou com sucesso.

## Causa raiz
A resposta automática era enviada para o mesmo alias de suporte que o gatilho monitorava, e o gatilho lia toda a caixa de entrada.

## Correção
* Chave de idempotência por conversa (`thread_id`): e-mails da mesma conversa são descartados.
* Gatilho do Gmail filtrado por `to:EMAIL_SUPORTE`, nunca lendo o resto da caixa.

## Como reconhecer de novo
Este tipo de falha aparece nas **métricas**, não nos incidentes: volume de execuções do F01 muito acima do normal em pouco tempo, todas com sucesso, e registros repetidos em `execucoes_log` com a mesma conversa.
Ação recomendada: sugerir desativar o F01 imediatamente (o laço consome cota e polui o Notion) e investigar o filtro do gatilho. Desativar é seguro: os e-mails ficam na caixa.
