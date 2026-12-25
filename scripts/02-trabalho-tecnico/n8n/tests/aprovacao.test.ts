import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decisaoDe,
  deveDiagnosticar,
  escaparMarkdown,
  resultadoDesativacao,
  resultadoReprocessamento,
  revalidar,
  textoAprovacao,
  textoResultado,
} from '../regras/aprovacao.ts';
import { codigoDe } from '../lib/bundle.ts';

const pedidoDes = { id: 7, acao: 'desativar_workflow', alvo_workflow_id: 'w1', alvo_workflow: '[DEMO] Pedidos', motivo: 'Falhas em série: 401 token=abc123', solicitante: 'agente', incidente_id: 9 };
const pedidoRep = { id: 8, acao: 'reprocessar_execucao', alvo_workflow_id: 'w1', alvo_workflow: '[DEMO] Pedidos', alvo_execucao_id: '120', motivo: 'timeout resolvido' };

test('texto da aprovação: Markdown escapado, segredo redigido e sem promessa de execução', () => {
  assert.equal(escaparMarkdown('a_b*c`d[e'), 'a\\_b\\*c\\`d\\[e');
  const t = textoAprovacao(pedidoDes);
  assert.match(t, /pedido #7/);
  assert.match(t, /Desativar workflow/);
  assert.match(t, /incidente #9/);
  assert.doesNotMatch(t, /abc123/);
  assert.match(t, /Nada foi executado/);
  assert.match(textoAprovacao(pedidoRep), /execução 120/);
});

test('decisão do Send and Wait: aprovada, recusada e expirada', () => {
  assert.deepEqual(decisaoDe({ data: { approved: true, responder: { username: 'ana' } } }), { status: 'aprovada', aprovador: '@ana' });
  assert.deepEqual(decisaoDe({ data: { approved: false, responder: { id: 42 } } }), { status: 'recusada', aprovador: '42' });
  assert.deepEqual(decisaoDe({ data: { approved: true } }), { status: 'aprovada', aprovador: 'link' });
  assert.deepEqual(decisaoDe({}), { status: 'expirada', aprovador: null });
});

test('revalidação antes de executar', () => {
  const wf = { id: 'w1', name: '[DEMO] Pedidos', active: true };
  assert.deepEqual(revalidar(pedidoDes, wf, null), { ok: true });
  assert.equal(revalidar(pedidoDes, { ...wf, active: false }, null).ok, false);
  assert.match(String(revalidar({ ...pedidoDes, alvo_workflow: '[F14-A] Central' }, { ...wf, name: '[F14-A] Central' }, null).motivo), /fora da lista/);
  const ex = { id: '120', workflowId: 'w1', status: 'error' };
  assert.deepEqual(revalidar(pedidoRep, wf, ex), { ok: true });
  assert.match(String(revalidar(pedidoRep, wf, { ...ex, status: 'success' }).motivo), /success/);
  assert.match(String(revalidar(pedidoRep, wf, { ...ex, retrySuccessId: '130' }).motivo), /130/);
  assert.match(String(revalidar(pedidoRep, wf, { ...ex, workflowId: 'w2' }).motivo), /não pertence/);
  assert.equal(revalidar(pedidoRep, wf, null).ok, false);
});

test('resultados das ações', () => {
  assert.equal(resultadoDesativacao({ statusCode: 200, body: { active: false } }).status, 'executada');
  assert.equal(resultadoDesativacao({ statusCode: 404, body: { message: 'not found' } }).status, 'falhou');
  assert.deepEqual(resultadoReprocessamento({ statusCode: 200, body: { id: '131' } }, { status: 'success' }).status, 'executada');
  const ainda = resultadoReprocessamento({ statusCode: 200, body: { id: '132' } }, { status: 'error' });
  assert.equal(ainda.status, 'falhou');
  assert.match(ainda.resultado, /causa ainda não foi resolvida/);
  assert.equal(resultadoReprocessamento({ statusCode: 200, body: { id: '133' } }, { status: 'running' }).status, 'executada');
  assert.equal(resultadoReprocessamento({ statusCode: 400, body: { message: 'x' } }, null).execucao_nova, null);
});

test('texto do resultado em HTML', () => {
  const t = textoResultado(pedidoDes, 'executada', 'Workflow <desativado>.', '@ana');
  assert.match(t, /✅ <b>Pedido #7<\/b> executado/);
  assert.match(t, /&lt;desativado&gt;/);
  assert.match(textoResultado(pedidoDes, 'expirada', 'Sem resposta.', null), /⌛.*expirou/);
});

test('F14-A só diagnostica incidentes dos workflows monitorados', () => {
  assert.equal(deveDiagnosticar('[F07] Triagem', true, 5), true);
  assert.equal(deveDiagnosticar('[DEMO] Pedidos', true, 5), true);
  assert.equal(deveDiagnosticar('[F07] Triagem', false, 5), false);
  assert.equal(deveDiagnosticar('[F07] Triagem', true, null), false);
  for (const w of ['[S03] Diagnóstico', '[S04-AG] Agente', '[SUB] Registrar log', '[F14-A] Central', '[F14-B] Relatório']) assert.equal(deveDiagnosticar(w, true, 1), false, w);
});

test('as regras de aprovação viram JS válido para o Code node', () => {
  const js = codigoDe(['classificar-erro.ts', 'ops-ferramentas.ts', 'aprovacao.ts'], 'return decisaoDe({ data: { approved: true } }).status;');
  assert.equal(new Function(js)(), 'aprovada');
});

test('deveDiagnosticar: refaz o diagnóstico uma vez ao atingir o limiar de recorrência', () => {
  assert.equal(deveDiagnosticar('[DEMO-EST] Estoque', false, 9, 2), false);
  assert.equal(deveDiagnosticar('[DEMO-EST] Estoque', false, 9, 3), true);
  assert.equal(deveDiagnosticar('[DEMO-EST] Estoque', false, 9, 4), false);
  assert.equal(deveDiagnosticar('[S03] Diagnóstico', false, 9, 3), false);
});
