---
id: rb-saldo
titulo: Runbook — saldo ou cobrança (402, billing, créditos esgotados)
tipo: runbook
causa: saldo
workflows: []
severidade: alta
atualizado_em: 2026-12-18
---

# Runbook — saldo ou cobrança

## Sinais
A Central de Erros (F14-A) classifica como `saldo`, severidade alta, quando a mensagem contém 402, "payment required", "billing", "insufficient balance", "insufficient funds" ou "quota exceeded for billing".
Diferente do `limite` (429), que passa sozinho em segundos ou minutos, falta de saldo **não se resolve esperando**: todas as chamadas ao provedor falham até alguém agir na conta.

## Onde pode acontecer
* Gemini: os workflows usam o nível gratuito do Google AI Studio. Se o projeto for ligado a uma conta de cobrança e ela for suspensa, as chamadas passam a falhar com erro de billing.
* Groq (AV-1 e AV-4, quando configurado): conta sem créditos.
* Supabase no plano gratuito não cobra, mas **pausa o projeto** por inatividade. Isso aparece como indisponibilidade (`ENOTFOUND`, "tenant/user not found"), não como saldo: ver `rb-indisponibilidade`.

## Diagnóstico
1. Identificar o provedor pelo nó que falhou (`detalhar_execucao`).
2. Ver se todos os nós do mesmo provedor falham desde o mesmo horário (`buscar_incidentes`, causa `saldo`).
3. Conferir se existe modelo reserva no fluxo: o F14-B e os nós de IA criados com `cadeiaIA` tentam um modelo reserva quando o principal falha; se o reserva do mesmo provedor também falha com billing, o problema é da conta e não do modelo.

## Ação
* Manual: regularizar a cobrança ou trocar a credencial por outra conta. O agente não mexe em pagamentos.
* Enquanto não houver saldo, sugerir `desativar_workflow` para fluxos de entrada pública (F06, AV-1, AV-2, AV-3), para que as pessoas não enviem formulários que vão falhar. Comunicar a coordenação/usuários por fora.
* Depois de regularizar, reprocessar as execuções perdidas com `reprocessar_execucao` (fluxos idempotentes).

## Quando escalar
Sempre: decisão de pagamento é do responsável financeiro/dono da conta.
