import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  consolidarStatus,
  formatarIncidentes,
  inteiro,
  listarExecucoes,
  metricasWorkflow,
  percentil,
  resolverWorkflow,
  resumirExecucao,
  siglaDe,
  validarDesativacao,
  validarReprocessamento,
} from '../regras/ops-ferramentas.ts';
import { codigoDe } from '../lib/bundle.ts';

const AGORA = Date.parse('2026-12-18T12:00:00Z');
const h = (horasAtras: number, ms = 1000) => ({
  startedAt: new Date(AGORA - horasAtras * 3600_000).toISOString(),
  stoppedAt: new Date(AGORA - horasAtras * 3600_000 + ms).toISOString(),
});

const WFS = [
  { id: 'w1', name: '[F07] Triagem de reclamações v2', active: true },
  { id: 'w2', name: '[F07-SLA] Alerta de SLA do N2', active: false },
  { id: 'w3', name: '[F14-A] Central de erros', active: true },
  { id: 'w4', name: '[AV-2] Aluno: inscrição em atividade', active: true },
];

const EXECS = [
  { id: 1, workflowId: 'w1', status: 'success', mode: 'webhook', ...h(1, 2000) },
  { id: 2, workflowId: 'w1', status: 'error', mode: 'webhook', ...h(2, 4000) },
  { id: 3, workflowId: 'w1', status: 'success', mode: 'webhook', ...h(3, 1000) },
  { id: 4, workflowId: 'w4', status: 'success', mode: 'webhook', ...h(5, 500) },
  { id: 5, workflowId: 'w1', status: 'error', mode: 'webhook', ...h(30, 500) },
  { id: 6, workflowId: 'w4', status: 'waiting', mode: 'webhook', startedAt: h(1).startedAt, stoppedAt: null },
];

test('S02: sigla e resolução de workflow por id, sigla, nome exato ou parte do nome', () => {
  assert.equal(siglaDe('[F07-SLA] Alerta'), 'F07-SLA');
  assert.equal(siglaDe('Sem sigla'), '');
  assert.equal(resolverWorkflow(WFS, 'w3')?.id, 'w3');
  assert.equal(resolverWorkflow(WFS, 'f07')?.id, 'w1', 'sigla exata não confunde F07 com F07-SLA');
  assert.equal(resolverWorkflow(WFS, '[F07-SLA]')?.id, 'w2');
  assert.equal(resolverWorkflow(WFS, 'inscrição')?.id, 'w4');
  assert.equal(resolverWorkflow(WFS, 'nada disso'), null);
  assert.equal(resolverWorkflow(WFS, ''), null);
});

test('S02: inteiro aplica padrão e limites', () => {
  assert.equal(inteiro('', 24, 1, 168), 24);
  assert.equal(inteiro(null, 24, 1, 168), 24);
  assert.equal(inteiro('abc', 24, 1, 168), 24);
  assert.equal(inteiro(1000, 24, 1, 168), 168);
  assert.equal(inteiro(0, 24, 1, 168), 1);
  assert.equal(inteiro('12', 24, 1, 168), 12);
});

test('S02: percentil por posto mais próximo', () => {
  assert.equal(percentil([], 50), null);
  assert.equal(percentil([5], 95), 5);
  assert.equal(percentil([4, 1, 3, 2], 50), 2);
  assert.equal(percentil([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95), 10);
});

test('S02: listar_execucoes filtra janela, workflow e status, mais recentes primeiro', () => {
  const r: any = listarExecucoes(EXECS, WFS, { workflow: 'F07', horas: 24 }, AGORA);
  assert.equal(r.total, 3);
  assert.deepEqual(r.execucoes.map((e: any) => e.execution_id), ['1', '2', '3']);
  assert.equal(r.execucoes[1].duracao_ms, 4000);
  assert.equal(r.execucoes[0].workflow, '[F07] Triagem de reclamações v2');
  const so: any = listarExecucoes(EXECS, WFS, { status: 'error', horas: 48, limite: 1 }, AGORA);
  assert.equal(so.total, 2);
  assert.equal(so.execucoes.length, 1);
  assert.match((listarExecucoes(EXECS, WFS, { workflow: 'X99' }, AGORA) as any).erro, /não encontrado/);
});

test('S02: metricas_workflow calcula taxa de sucesso, p50/p95 e última falha', () => {
  const r: any = metricasWorkflow(EXECS, WFS, { horas: 24 }, AGORA);
  assert.equal(r.total_execucoes, 5);
  assert.equal(r.total_erros, 1);
  assert.equal(r.taxa_sucesso_geral, 75);
  const f07 = r.por_workflow.find((w: any) => w.workflow.startsWith('[F07]'));
  assert.equal(f07.execucoes, 3);
  assert.equal(f07.taxa_sucesso, 66.7);
  assert.equal(f07.duracao_p50_ms, 2000);
  assert.equal(f07.duracao_p95_ms, 4000);
  assert.equal(f07.ultima_falha.execution_id, '2');
  const av2 = r.por_workflow.find((w: any) => w.workflow.startsWith('[AV-2]'));
  assert.equal(av2.em_andamento_ou_espera, 1);
  assert.equal(av2.taxa_sucesso, 100);
  assert.equal(r.por_workflow[0].workflow, f07.workflow, 'workflows com mais erros primeiro');
});

const EXEC_ERRO = {
  id: '2',
  workflowId: 'w1',
  status: 'error',
  mode: 'webhook',
  ...h(2, 4000),
  workflowData: { name: '[F07] Triagem de reclamações v2' },
  data: {
    resultData: {
      lastNodeExecuted: 'Dados da decisão',
      error: { message: "Cannot read properties of undefined (reading 'json')", node: { name: 'Dados da decisão' } },
      runData: {
        Formulário: [{ executionStatus: 'success', executionTime: 3, data: { main: [[{ json: { email: 'a@b.com' } }]] } }],
        'Dados da decisão': [{ executionStatus: 'error', executionTime: 1, error: { message: 'falhou api_key=SEGREDO123 de fulano@x.com' } }],
      },
    },
  },
};

test('S02: detalhar_execucao resume nós e erro, classifica a causa e não vaza dados nem segredos', () => {
  const r: any = resumirExecucao(EXEC_ERRO);
  assert.equal(r.workflow, '[F07] Triagem de reclamações v2');
  assert.equal(r.duracao_ms, 4000);
  assert.equal(r.erro.no, 'Dados da decisão');
  assert.equal(r.erro.causa, 'dados');
  assert.equal(r.nos.length, 2);
  assert.equal(r.nos[0].itens_saida, 1);
  const json = JSON.stringify(r);
  assert.doesNotMatch(json, /a@b\.com|SEGREDO123|fulano@x\.com/);
  assert.match(String((resumirExecucao(null) as any).erro), /não encontrada/);
});

test('S02: buscar_incidentes formata linhas, redige mensagens e ignora a linha vazia do Postgres', () => {
  const r: any = formatarIncidentes(
    [{ id: 5, workflow: '[F07] X', no: 'N', causa: 'dados', severidade: 'media', mensagem: 'token=abc123 erro', ocorrencias: 2 }, {}],
    { causa: 'dados' },
  );
  assert.equal(r.total, 1);
  assert.equal(r.incidentes[0].incidente_id, '5');
  assert.doesNotMatch(r.incidentes[0].mensagem, /abc123/);
  assert.equal(r.filtro.dias, 30);
});

test('S02: pedido de reprocessamento só para execução com erro de workflow permitido e com motivo', () => {
  const ok = validarReprocessamento(EXEC_ERRO, WFS, { motivo: 'Falha de dados corrigida no fluxo (pm-04)', incidente_id: '5' });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.pedido.alvo_execucao_id, '2');
    assert.equal(ok.pedido.incidente_id, '5');
  }
  const sucesso = validarReprocessamento({ ...EXEC_ERRO, status: 'success' }, WFS, { motivo: 'motivo suficiente' });
  assert.equal(sucesso.ok, false);
  const central = validarReprocessamento({ ...EXEC_ERRO, workflowId: 'w3', workflowData: { name: '[F14-A] Central de erros' } }, WFS, { motivo: 'motivo suficiente' });
  assert.equal(central.ok, false);
  if (!central.ok) assert.match(central.recusa, /não permitida/);
  const semMotivo = validarReprocessamento(EXEC_ERRO, WFS, { motivo: 'x' });
  assert.equal(semMotivo.ok, false);
  const jaFeito = validarReprocessamento({ ...EXEC_ERRO, retrySuccessId: '9' }, WFS, { motivo: 'motivo suficiente' });
  assert.equal(jaFeito.ok, false);
  assert.equal(validarReprocessamento(null, WFS, { execution_id: '77' }).ok, false);
});

test('S02: pedido de desativação respeita allowlist e estado atual', () => {
  const ok = validarDesativacao(WFS, { workflow: 'AV-2', motivo: 'Falhando em série por credencial vencida' });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.pedido.acao, 'desativar_workflow');
  assert.equal(validarDesativacao(WFS, { workflow: 'F14-A', motivo: 'motivo suficiente' }).ok, false);
  const inativo = validarDesativacao(WFS, { workflow: 'F07-SLA', motivo: 'motivo suficiente' });
  assert.equal(inativo.ok, false);
  if (!inativo.ok) assert.match(inativo.recusa, /já está desativado/);
  assert.equal(validarDesativacao(WFS, { workflow: 'inexistente', motivo: 'motivo suficiente' }).ok, false);
});

test('S02: status consolida serviços fora do ar e redige detalhes', () => {
  const r = consolidarStatus([
    { servico: 'gemini', ok: true },
    { servico: 'supabase', ok: false, detalhe: 'connect ECONNREFUSED postgres://u:senha@host/db' },
  ]);
  assert.equal(r.todos_ok, false);
  assert.deepEqual(r.fora_do_ar, ['supabase']);
  assert.doesNotMatch(JSON.stringify(r), /senha@host/);
});

test('S02: bundle das regras para Code node é JS sem import/export e executa', () => {
  const js = codigoDe(['classificar-erro.ts', 'ops-ferramentas.ts'], 'return siglaDe("[AV-1R] Revisão");');
  assert.doesNotMatch(js, /^\s*(import|export)\s/m);
  assert.equal(new Function(js)(), 'AV-1R');
});
