---
id: rb-timeout
titulo: Runbook — tempo esgotado (timeout, ETIMEDOUT, ESOCKETTIMEDOUT)
tipo: runbook
causa: timeout
workflows: []
severidade: media
atualizado_em: 2026-12-18
---

# Runbook — tempo esgotado

## Sinais
A Central de Erros (F14-A) classifica como `timeout`, severidade média, quando a mensagem contém "timeout", "timed out", "ETIMEDOUT" ou "ESOCKETTIMEDOUT".
Nos workflows do Trabalho 2 os pontos lentos são: leitura de nota fiscal por imagem no F06 (Gemini com arquivo), geração de certificado PDF no AV-3, chamadas ao Apps Script da Agenda Voluntária (AV-1 a AV-4) e consultas ao Supabase quando o projeto está acordando de uma pausa.

## Diagnóstico
1. Ver a duração das execuções recentes do workflow (`metricas_workflow`, p50 e p95). Se o p95 subiu aos poucos, o serviço está ficando lento; se só uma execução estourou, foi pontual.
2. Verificar se o serviço externo está de pé (`status_servicos`). Timeout em série junto com falhas de conexão indica indisponibilidade (ver `rb-indisponibilidade`).
3. No F06, conferir o tamanho do arquivo enviado: fotos muito grandes deixam a leitura pelo Gemini mais lenta.
4. Modelos com raciocínio respondem mais devagar e gastam mais tokens; o defeito 7 do Trabalho 2 mostra o efeito colateral (respostas cortadas).

## Ação
* Timeout pontual: sugerir `reprocessar_execucao` (os fluxos de formulário recusam duplicados, então reprocessar é seguro).
* Timeouts em série em um serviço: tratar como indisponibilidade; se o fluxo recebe entradas públicas, avaliar `desativar_workflow` temporariamente.
* Melhoria (manual): aumentar o tempo limite do nó HTTP, reduzir a imagem antes de enviar à IA, usar modelo mais rápido nos passos simples.

## Quando escalar
Se o Apps Script da Agenda Voluntária fica lento de forma persistente, escalar para quem mantém a planilha (o LockService pode estar segurando chamadas concorrentes).
