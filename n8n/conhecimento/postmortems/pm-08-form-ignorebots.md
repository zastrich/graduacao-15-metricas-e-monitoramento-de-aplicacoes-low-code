---
id: pm-08-form-ignorebots
titulo: Postmortem 8 — formulários respondiam 401 aos scripts de teste (ignoreBots)
tipo: postmortem
causa: credencial
workflows: [F06, F07, AV-1, AV-2, AV-3]
severidade: baixa
defeito: 8
corrigido_em: 2026-11-22
atualizado_em: 2026-12-18
---

# Postmortem 8 — formulários respondiam 401 aos scripts de teste

## Resumo
Nos testes de 22/11/2026, os scripts que enviavam formulários automaticamente (`submeter-reembolso.ts`, `submeter-reclamacao.ts`) recebiam **HTTP 401** dos Form Triggers do F06, F07 e da Agenda Voluntária. Pelo navegador, os mesmos formulários funcionavam.

## Impacto
Só os testes automatizados foram afetados. Usuários reais não.

## Causa raiz
O Form Trigger do n8n tem a opção `ignoreBots`, que rejeita requisições cujo User-Agent parece de robô (Node.js, curl). **Não era credencial vencida**, apesar do 401.

## Correção
Os scripts de teste passaram a enviar um User-Agent de navegador. A proteção `ignoreBots` foi mantida nos formulários.

## Como reconhecer de novo
401 vindo de um **formulário ou webhook do próprio n8n**, chamado por script, enquanto o acesso pelo navegador funciona e nenhum nó com credencial falhou. A Central de Erros nem registra, porque a execução não chega a começar.
Ação recomendada: não renovar credenciais; conferir o User-Agent do cliente. Distinguir do runbook `rb-credencial`, que trata 401 de serviços externos (Gemini, Google, Notion).
