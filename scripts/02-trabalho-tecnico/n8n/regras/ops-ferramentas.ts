/**
 * Regras das ferramentas MCP do S02 (servidor ops-tools).
 * Sem dependências: transpilado e embutido no Code node junto com classificar-erro.ts
 * (usa redigir e classificar, que precisam vir antes no bundle).
 *
 * As ferramentas recebem os dados crus da API do n8n e do Supabase e devolvem
 * respostas curtas, sem segredos e com os IDs que o agente deve citar.
 */
import { classificar, redigir } from './classificar-erro.ts';

export interface WorkflowInfo {
  id: string;
  name: string;
  active?: boolean;
}

export interface ExecucaoApi {
  id: string | number;
  workflowId: string;
  status: string;
  mode?: string;
  startedAt?: string | null;
  stoppedAt?: string | null;
  retryOf?: string | null;
}

/**
 * Workflows sobre os quais o agente pode pedir ação (nunca a central de erros nem o próprio Sentinela).
 * DEMO e DEMO-EST = workflows de demonstração com falhas controladas (workflows/demo.ts), usados nos testes e no vídeo.
 */
export const SIGLAS_PERMITIDAS = ['F01', 'F06', 'F07', 'F07-SLA', 'AV-1', 'AV-1R', 'AV-2', 'AV-3', 'AV-4', 'DEMO', 'DEMO-EST'];

export const LIMITES = { horasPadrao: 24, horasMax: 168, limitePadrao: 20, limiteMax: 50 };

/** Sigla entre colchetes no início do nome: "[F07-SLA] Alerta" → "F07-SLA". */
export function siglaDe(nome: string): string {
  const m = String(nome ?? '').match(/^\[([A-Za-z0-9-]+)\]/);
  return m ? m[1].toUpperCase() : '';
}

/** Número inteiro dentro de [min, max]; vazio ou inválido vira o padrão. */
export function inteiro(valor: unknown, padrao: number, min: number, max: number): number {
  const n = Number(valor);
  if (valor === null || valor === undefined || valor === '' || !Number.isFinite(n)) return padrao;
  return Math.min(max, Math.max(min, Math.round(n)));
}

const texto = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

/** Acha um workflow por ID, sigla ("F07", "av-2") ou parte do nome. */
export function resolverWorkflow(workflows: WorkflowInfo[], termo: unknown): WorkflowInfo | null {
  const t = texto(termo);
  if (!t) return null;
  const tl = t.toLowerCase();
  return (
    workflows.find((w) => w.id === t) ??
    workflows.find((w) => siglaDe(w.name) === t.toUpperCase().replace(/^\[|\]$/g, '')) ??
    workflows.find((w) => w.name.toLowerCase() === tl) ??
    workflows.find((w) => w.name.toLowerCase().includes(tl)) ??
    null
  );
}

export function duracaoMs(e: { startedAt?: string | null; stoppedAt?: string | null }): number | null {
  const a = Date.parse(String(e.startedAt ?? ''));
  const b = Date.parse(String(e.stoppedAt ?? ''));
  return Number.isFinite(a) && Number.isFinite(b) && b >= a ? b - a : null;
}

/** Percentil pelo método do posto mais próximo (lista já sem nulos). */
export function percentil(valores: number[], p: number): number | null {
  if (!valores.length) return null;
  const v = [...valores].sort((x, y) => x - y);
  return v[Math.min(v.length - 1, Math.max(0, Math.ceil((p / 100) * v.length) - 1))];
}

function filtrar(execs: ExecucaoApi[], wf: WorkflowInfo | null, horas: number, agora: number): ExecucaoApi[] {
  const desde = agora - horas * 3600_000;
  return execs.filter((e) => (!wf || e.workflowId === wf.id) && Date.parse(String(e.startedAt ?? '')) >= desde);
}

function erroDeFiltro(termo: unknown, wf: WorkflowInfo | null): string | null {
  return texto(termo) && !wf ? `Workflow "${texto(termo)}" não encontrado. Use a sigla (ex.: F07) ou parte do nome.` : null;
}

export function listarExecucoes(
  execs: ExecucaoApi[],
  workflows: WorkflowInfo[],
  args: { workflow?: unknown; status?: unknown; horas?: unknown; limite?: unknown },
  agora: number,
) {
  const wf = resolverWorkflow(workflows, args.workflow);
  const erro = erroDeFiltro(args.workflow, wf);
  if (erro) return { erro };
  const horas = inteiro(args.horas, LIMITES.horasPadrao, 1, LIMITES.horasMax);
  const limite = inteiro(args.limite, LIMITES.limitePadrao, 1, LIMITES.limiteMax);
  const status = texto(args.status).toLowerCase();
  const nomes = new Map(workflows.map((w) => [w.id, w.name]));
  const lista = filtrar(execs, wf, horas, agora)
    .filter((e) => !status || e.status === status)
    .sort((a, b) => Date.parse(String(b.startedAt)) - Date.parse(String(a.startedAt)));
  return {
    periodo_horas: horas,
    filtro: { workflow: wf?.name ?? 'todos', status: status || 'todos' },
    total: lista.length,
    execucoes: lista.slice(0, limite).map((e) => ({
      execution_id: String(e.id),
      workflow: nomes.get(e.workflowId) ?? e.workflowId,
      status: e.status,
      inicio: e.startedAt ?? null,
      duracao_ms: duracaoMs(e),
      modo: e.mode ?? null,
      reprocessamento_de: e.retryOf ?? null,
    })),
  };
}

export function metricasWorkflow(
  execs: ExecucaoApi[],
  workflows: WorkflowInfo[],
  args: { workflow?: unknown; horas?: unknown },
  agora: number,
) {
  const wf = resolverWorkflow(workflows, args.workflow);
  const erro = erroDeFiltro(args.workflow, wf);
  if (erro) return { erro };
  const horas = inteiro(args.horas, LIMITES.horasPadrao, 1, LIMITES.horasMax);
  const grupos = new Map<string, ExecucaoApi[]>();
  for (const e of filtrar(execs, wf, horas, agora)) {
    if (!grupos.has(e.workflowId)) grupos.set(e.workflowId, []);
    grupos.get(e.workflowId)!.push(e);
  }
  const nomes = new Map(workflows.map((w) => [w.id, w.name]));
  const porWorkflow = [...grupos.entries()].map(([id, lista]) => {
    const fim = lista.filter((e) => e.status === 'success' || e.status === 'error' || e.status === 'crashed');
    const sucesso = lista.filter((e) => e.status === 'success').length;
    const falhas = lista.filter((e) => e.status === 'error' || e.status === 'crashed');
    const duracoes = fim.map(duracaoMs).filter((d): d is number => d !== null);
    const ultimaFalha = falhas.sort((a, b) => Date.parse(String(b.startedAt)) - Date.parse(String(a.startedAt)))[0];
    return {
      workflow: nomes.get(id) ?? id,
      execucoes: lista.length,
      sucesso,
      erro: falhas.length,
      em_andamento_ou_espera: lista.length - fim.length,
      taxa_sucesso: fim.length ? Math.round((sucesso / fim.length) * 1000) / 10 : null,
      duracao_p50_ms: percentil(duracoes, 50),
      duracao_p95_ms: percentil(duracoes, 95),
      ultima_falha: ultimaFalha ? { execution_id: String(ultimaFalha.id), inicio: ultimaFalha.startedAt ?? null } : null,
    };
  });
  porWorkflow.sort((a, b) => b.erro - a.erro || b.execucoes - a.execucoes);
  const total = porWorkflow.reduce((s, w) => s + w.execucoes, 0);
  const erros = porWorkflow.reduce((s, w) => s + w.erro, 0);
  const sucessos = porWorkflow.reduce((s, w) => s + w.sucesso, 0);
  return {
    periodo_horas: horas,
    filtro: { workflow: wf?.name ?? 'todos' },
    total_execucoes: total,
    total_erros: erros,
    taxa_sucesso_geral: sucessos + erros ? Math.round((sucessos / (sucessos + erros)) * 1000) / 10 : null,
    por_workflow: porWorkflow,
  };
}

/** Resume uma execução completa (includeData=true) sem devolver os dados dos itens. */
export function resumirExecucao(x: any) {
  if (!x || !x.id) return { erro: 'Execução não encontrada.' };
  const rd = x.data?.resultData ?? {};
  const nos = Object.entries(rd.runData ?? {}).map(([no, runs]: [string, any]) => {
    const ultimo = (runs as any[])[(runs as any[]).length - 1] ?? {};
    const saida = ultimo.data?.main?.[0];
    return {
      no,
      status: ultimo.executionStatus ?? (ultimo.error ? 'error' : 'success'),
      duracao_ms: ultimo.executionTime ?? null,
      itens_saida: Array.isArray(saida) ? saida.length : null,
      execucoes_do_no: (runs as any[]).length,
      erro: ultimo.error ? redigir([ultimo.error.message, ultimo.error.description].filter(Boolean).join(' · ')) : undefined,
    };
  });
  const erroBruto = rd.error ? [rd.error.message, rd.error.description].filter(Boolean).join(' · ') : '';
  const noErro = rd.error?.node?.name ?? nos.find((n) => n.status === 'error')?.no ?? null;
  return {
    execution_id: String(x.id),
    workflow: x.workflowData?.name ?? x.workflowId,
    workflow_id: x.workflowId,
    status: x.status,
    modo: x.mode ?? null,
    inicio: x.startedAt ?? null,
    fim: x.stoppedAt ?? null,
    duracao_ms: duracaoMs(x),
    reprocessamento_de: x.retryOf ?? null,
    ultimo_no: rd.lastNodeExecuted ?? null,
    erro: erroBruto ? { no: noErro, mensagem: redigir(erroBruto), ...classificar(erroBruto) } : null,
    nos,
  };
}

/** Linhas de `incidentes` → resposta curta. */
export function formatarIncidentes(linhas: any[], args: { texto?: unknown; causa?: unknown; workflow?: unknown; dias?: unknown }) {
  const lista = linhas.filter((l) => l && l.id !== undefined && l.id !== null);
  return {
    filtro: { texto: texto(args.texto) || null, causa: texto(args.causa) || null, workflow: texto(args.workflow) || null, dias: inteiro(args.dias, 30, 1, 365) },
    total: lista.length,
    incidentes: lista.map((l) => ({
      incidente_id: String(l.id),
      workflow: l.workflow,
      no: l.no,
      causa: l.causa,
      severidade: l.severidade,
      mensagem: redigir(String(l.mensagem ?? '')).slice(0, 300),
      ocorrencias: Number(l.ocorrencias ?? 1),
      primeira_em: l.primeira_em ?? l.criado_em ?? null,
      ultima_em: l.ultima_em ?? null,
      ultima_execucao_id: l.ultima_execucao_id ?? null,
    })),
  };
}

export type ResultadoPedido =
  | { ok: true; pedido: { acao: string; alvo_workflow_id: string; alvo_workflow: string; alvo_execucao_id: string | null; motivo: string; incidente_id: string | null } }
  | { ok: false; recusa: string };

function checarAlvo(wf: WorkflowInfo | null, termo: string): string | null {
  if (!wf) return `Workflow "${termo}" não encontrado.`;
  const sigla = siglaDe(wf.name);
  if (!SIGLAS_PERMITIDAS.includes(sigla))
    return `Ação não permitida em "${wf.name}": só os workflows monitorados (${SIGLAS_PERMITIDAS.join(', ')}) podem ser reprocessados ou desativados.`;
  return null;
}

function checarMotivo(motivo: unknown): string | null {
  return texto(motivo).length < 10 ? 'Informe o motivo do pedido (mínimo 10 caracteres), citando a evidência.' : null;
}

/** Valida um pedido de reprocessamento a partir da execução detalhada. */
export function validarReprocessamento(exec: any, workflows: WorkflowInfo[], args: { execution_id?: unknown; motivo?: unknown; incidente_id?: unknown }): ResultadoPedido {
  if (!exec || !exec.id) return { ok: false, recusa: `Execução "${texto(args.execution_id)}" não encontrada.` };
  const wf = workflows.find((w) => w.id === exec.workflowId) ?? { id: exec.workflowId, name: exec.workflowData?.name ?? '' };
  const alvo = checarAlvo(wf, exec.workflowId);
  if (alvo) return { ok: false, recusa: alvo };
  if (exec.status !== 'error' && exec.status !== 'crashed')
    return { ok: false, recusa: `A execução ${exec.id} terminou com status "${exec.status}"; só execuções com erro podem ser reprocessadas.` };
  if (exec.retrySuccessId) return { ok: false, recusa: `A execução ${exec.id} já foi reprocessada com sucesso (execução ${exec.retrySuccessId}).` };
  const motivo = checarMotivo(args.motivo);
  if (motivo) return { ok: false, recusa: motivo };
  return {
    ok: true,
    pedido: {
      acao: 'reprocessar_execucao',
      alvo_workflow_id: wf.id,
      alvo_workflow: wf.name,
      alvo_execucao_id: String(exec.id),
      motivo: redigir(texto(args.motivo)).slice(0, 500),
      incidente_id: texto(args.incidente_id) || null,
    },
  };
}

/** Valida um pedido de desativação de workflow. */
export function validarDesativacao(workflows: WorkflowInfo[], args: { workflow?: unknown; motivo?: unknown; incidente_id?: unknown }): ResultadoPedido {
  const termo = texto(args.workflow);
  const wf = resolverWorkflow(workflows, termo);
  const alvo = checarAlvo(wf, termo);
  if (alvo) return { ok: false, recusa: alvo };
  if (wf!.active === false) return { ok: false, recusa: `O workflow "${wf!.name}" já está desativado.` };
  const motivo = checarMotivo(args.motivo);
  if (motivo) return { ok: false, recusa: motivo };
  return {
    ok: true,
    pedido: {
      acao: 'desativar_workflow',
      alvo_workflow_id: wf!.id,
      alvo_workflow: wf!.name,
      alvo_execucao_id: null,
      motivo: redigir(texto(args.motivo)).slice(0, 500),
      incidente_id: texto(args.incidente_id) || null,
    },
  };
}

/** Consolida as checagens de saúde (cada uma: nome, ok, duração, detalhe). */
export function consolidarStatus(checagens: Array<{ servico: string; ok: boolean; duracao_ms?: number | null; detalhe?: string }>) {
  const fora = checagens.filter((c) => !c.ok).map((c) => c.servico);
  return {
    todos_ok: fora.length === 0,
    fora_do_ar: fora,
    servicos: checagens.map((c) => ({ ...c, detalhe: c.detalhe ? redigir(c.detalhe).slice(0, 200) : undefined })),
  };
}
