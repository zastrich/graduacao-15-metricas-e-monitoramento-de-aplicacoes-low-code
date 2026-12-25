---
id: rb-indisponibilidade
titulo: Runbook — serviço indisponível (5xx, ECONNREFUSED, ENOTFOUND, overloaded)
tipo: runbook
causa: indisponibilidade
workflows: []
severidade: media
atualizado_em: 2026-12-18
---

# Runbook — serviço indisponível

## Sinais
A Central de Erros (F14-A) classifica como `indisponibilidade`, severidade média, quando a mensagem contém ECONNREFUSED, ENOTFOUND, ECONNRESET, 500 a 504, "service unavailable", "bad gateway", "overloaded" ou "socket hang up".
Casos já vistos no ambiente:
* Gemini respondendo **503 "model is overloaded"** em um modelo específico (defeito 7 do Trabalho 2, com `gemini-3.8-flash`); outro modelo da mesma família respondia normalmente.
* Supabase com o projeto **pausado** por inatividade no plano gratuito: o pooler responde "tenant/user not found" e o domínio do projeto não resolve (ENOTFOUND). Aconteceu em dezembro de 2026; foi resolvido restaurando o projeto no painel.
* Teste controlado do F14-A: `connect ECONNREFUSED` para um banco inexistente (incidente 2).

## Diagnóstico
1. Rodar `status_servicos` para saber se Gemini, Supabase e Telegram respondem agora.
2. Ver se o erro atinge um único modelo ou endpoint (troca de modelo resolve) ou o serviço inteiro (só esperar ou restaurar).
3. Se for o Supabase: o F14-A tem caminho de contingência sem banco (manda o alerta mesmo sem gravar o incidente), mas F07 e F14-B dependem do banco e vão falhar.
4. Erros 5xx isolados e passageiros são comuns no Gemini; os nós com modelo reserva normalmente absorvem e o erro nem chega à Central.

## Ação
* Indisponibilidade passageira: aguardar e sugerir `reprocessar_execucao` depois que `status_servicos` mostrar o serviço de pé.
* Modelo sobrecarregado de forma recorrente: correção manual, trocar o modelo no nó (como no defeito 7) ou configurar modelo reserva.
* Supabase pausado: restaurar o projeto no painel do Supabase (ação humana, exige login). Sem isso a base de conhecimento do próprio Sentinela também fica fora.
* Indisponibilidade longa com entradas públicas: sugerir `desativar_workflow` dos formulários afetados.

## Quando escalar
Se o serviço continua fora por mais de 1 hora, ou se o Supabase precisa ser restaurado, escalar para o responsável pelo ambiente.
