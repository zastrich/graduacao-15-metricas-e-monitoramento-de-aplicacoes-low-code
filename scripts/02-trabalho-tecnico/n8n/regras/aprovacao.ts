/**
 * Regras do S05 (aprovação humana e execução da ação aprovada) e da integração F14-A → S03.
 * Sem dependências externas: embutido nos Code nodes junto com classificar-erro.ts e
 * ops-ferramentas.ts (usa redigir, siglaDe e SIGLAS_PERMITIDAS).
 */
import { redigir } from './classificar-erro.ts';
import { SIGLAS_PERMITIDAS, siglaDe } from './ops-ferramentas.ts';

export const ESPERA_APROVACAO_HORAS = 4;

export interface Pedido {
  id: string | number;
  acao: string;
  alvo_workflow_id: string;
  alvo_workflow: string;
  alvo_execucao_id?: string | null;
  motivo?: string | null;
  solicitante?: string | null;
  incidente_id?: string | number | null;
  status?: string;
  criado_em?: string | null;
}

/** Escapa os caracteres especiais do Markdown (v1) do Telegram, usado pelo Send and Wait. */
export function escaparMarkdown(t: unknown): string {
  return String(t ?? '').replace(/([_*`\[])/g, '\\$1');
}

const NOME_ACAO: Record<string, string> = { reprocessar_execucao: 'Reprocessar execução', desativar_workflow: 'Desativar workflow' };

/** Mensagem do pedido de aprovação (Markdown). */
export function textoAprovacao(p: Pedido): string {
  const alvo = p.acao === 'reprocessar_execucao' ? `${p.alvo_workflow} · execução ${p.alvo_execucao_id}` : p.alvo_workflow;
  const linhas = [
    `🛂 *Aprovação necessária · pedido #${escaparMarkdown(p.id)}*`,
    `*Ação:* ${escaparMarkdown(NOME_ACAO[p.acao] ?? p.acao)}`,
    `*Alvo:* ${escaparMarkdown(alvo)}`,
    `*Motivo:* ${escaparMarkdown(redigir(String(p.motivo ?? '')).slice(0, 500))}`,
    `*Solicitante:* ${escaparMarkdown(p.solicitante ?? 'agente')}${p.incidente_id ? ` · incidente #${escaparMarkdown(p.incidente_id)}` : ''}`,
    '',
    `Nada foi executado. Expira em ${ESPERA_APROVACAO_HORAS} h sem resposta.`,
  ];
  return linhas.join('\n');
}

/** Interpreta a saída do Send and Wait (aprovação no chat ou por link; vazio = tempo esgotado). */
export function decisaoDe(saida: any): { status: 'aprovada' | 'recusada' | 'expirada'; aprovador: string | null } {
  const d = saida?.data ?? {};
  const r = d.responder ?? {};
  const aprovador = r.username ? `@${r.username}` : r.firstName || r.first_name || (r.id != null ? String(r.id) : null);
  if (d.approved === true) return { status: 'aprovada', aprovador: aprovador ?? 'link' };
  if (d.approved === false) return { status: 'recusada', aprovador: aprovador ?? 'link' };
  return { status: 'expirada', aprovador: null };
}

/** Revalida o pedido antes de executar (o estado pode ter mudado durante a espera). */
export function revalidar(p: Pedido, workflowAtual: { id?: string; name?: string; active?: boolean } | null, execucao: any): { ok: boolean; motivo?: string } {
  const sigla = siglaDe(workflowAtual?.name ?? p.alvo_workflow);
  if (!SIGLAS_PERMITIDAS.includes(sigla)) return { ok: false, motivo: `Workflow "${p.alvo_workflow}" fora da lista permitida.` };
  if (p.acao === 'desativar_workflow') {
    if (!workflowAtual) return { ok: false, motivo: 'Workflow não encontrado.' };
    if (workflowAtual.active === false) return { ok: false, motivo: 'O workflow já estava desativado.' };
    return { ok: true };
  }
  if (p.acao === 'reprocessar_execucao') {
    if (!execucao?.id) return { ok: false, motivo: `Execução ${p.alvo_execucao_id} não encontrada.` };
    if (String(execucao.workflowId) !== String(p.alvo_workflow_id)) return { ok: false, motivo: 'A execução não pertence ao workflow do pedido.' };
    if (execucao.status !== 'error' && execucao.status !== 'crashed') return { ok: false, motivo: `A execução terminou com status "${execucao.status}".` };
    if (execucao.retrySuccessId) return { ok: false, motivo: `Já reprocessada com sucesso (execução ${execucao.retrySuccessId}).` };
    return { ok: true };
  }
  return { ok: false, motivo: `Ação desconhecida: ${p.acao}.` };
}

/** Resultado da chamada de desativação (resposta completa do HTTP Request). */
export function resultadoDesativacao(resp: any): { status: 'executada' | 'falhou'; resultado: string } {
  if (resp?.statusCode === 200 && resp.body?.active === false) return { status: 'executada', resultado: 'Workflow desativado.' };
  return { status: 'falhou', resultado: `Falha ao desativar (HTTP ${resp?.statusCode ?? '?'}): ${redigir(JSON.stringify(resp?.body ?? resp?.error ?? '')).slice(0, 300)}` };
}

/** Resultado do reprocessamento: resposta do POST retry e a execução nova lida depois da espera. */
export function resultadoReprocessamento(respRetry: any, nova: any): { status: 'executada' | 'falhou'; resultado: string; execucao_nova: string | null } {
  if (respRetry?.statusCode !== 200 || !respRetry.body?.id)
    return { status: 'falhou', resultado: `Falha ao reprocessar (HTTP ${respRetry?.statusCode ?? '?'}): ${redigir(JSON.stringify(respRetry?.body ?? '')).slice(0, 300)}`, execucao_nova: null };
  const id = String(respRetry.body.id);
  const st = nova?.status ?? respRetry.body.status ?? 'desconhecido';
  if (st === 'success') return { status: 'executada', resultado: `Reprocessada com sucesso: execução ${id}.`, execucao_nova: id };
  if (st === 'running' || st === 'waiting' || st === 'new') return { status: 'executada', resultado: `Reprocessamento iniciado: execução ${id} (status ${st}).`, execucao_nova: id };
  return { status: 'falhou', resultado: `O reprocessamento rodou, mas a execução ${id} terminou com status "${st}". A causa ainda não foi resolvida.`, execucao_nova: id };
}

/** Mensagem final no Telegram (HTML). */
export function textoResultado(p: Pedido, status: string, resultado: string, aprovador: string | null): string {
  const esc = (t: unknown) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const icone: Record<string, string> = { executada: '✅', falhou: '⚠️', recusada: '❌', expirada: '⌛' };
  const rotulo: Record<string, string> = { executada: 'executado', falhou: 'falhou', recusada: 'recusado', expirada: 'expirou sem resposta' };
  return `${icone[status] ?? '•'} <b>Pedido #${esc(p.id)}</b> ${rotulo[status] ?? esc(status)} · ${esc(NOME_ACAO[p.acao] ?? p.acao)} em ${esc(p.alvo_workflow)}${aprovador ? `\n<b>Decisão:</b> ${esc(aprovador)}` : ''}\n${esc(resultado)}`;
}

/**
 * F14-A: diagnosticar com o agente? Na primeira ocorrência da hora (mesma regra do alerta) e,
 * uma única vez, quando o incidente atinge LIMIAR_RECORRENCIA ocorrências (falha em série: o
 * diagnóstico é refeito com o histórico, e o runbook pode pedir outra ação, como desativar).
 * Nunca para erros do próprio Sentinela, da central ou do log, para não entrar em laço.
 */
export const LIMIAR_RECORRENCIA = 3;

export function deveDiagnosticar(workflow: unknown, deveAlertar: unknown, incidenteId: unknown, ocorrencias?: unknown): boolean {
  if (incidenteId === null || incidenteId === undefined || incidenteId === '') return false;
  if (deveAlertar === false && Number(ocorrencias) !== LIMIAR_RECORRENCIA) return false;
  return !/^\[(S\d{2}(-[A-Z]+)?|SUB|F14-?[AB]?|SPIKE)\]/i.test(String(workflow ?? ''));
}
