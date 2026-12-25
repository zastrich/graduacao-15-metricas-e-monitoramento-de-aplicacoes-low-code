import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { extrairTokens, fmtDuracao, fmtPct, gerarPainel, juntarIndicadores, textoResumoDiario } from '../regras/metricas.ts';
import { CONJUNTO, documentosCitados, pontuar, promptJuiz, resumirRodada, textoAvaliacao } from '../regras/avaliacao.ts';
import { codigoDe } from '../lib/bundle.ts';
import { RAIZ } from '../lib/estado.ts';

const run = (p: number, c: number) => ({ data: { ai_languageModel: [[{ json: { response: {}, tokenUsage: { promptTokens: p, completionTokens: c, totalTokens: p + c } } }]] } });

test('extrairTokens soma as chamadas e detecta o modelo reserva', () => {
  assert.deepEqual(extrairTokens({ 'Gemini principal': [run(2000, 30), run(2500, 120)] }), { tokens_entrada: 4500, tokens_saida: 150, chamadas_modelo: 2, usou_reserva: false });
  const r = extrairTokens({ 'Gemini principal': [{ error: { message: '503' } }], 'Gemini reserva': [run(1000, 50)] });
  assert.equal(r.usou_reserva, true);
  assert.equal(r.tokens_entrada, 1000);
  assert.deepEqual(extrairTokens(undefined), { tokens_entrada: 0, tokens_saida: 0, chamadas_modelo: 0, usou_reserva: false });
});

test('formatação de duração e porcentagem', () => {
  assert.equal(fmtDuracao(850), '850 ms');
  assert.equal(fmtDuracao(10591), '10,6 s');
  assert.equal(fmtDuracao(126000), '2 min');
  assert.equal(fmtDuracao(null), '–');
  assert.equal(fmtPct(96.2), '96,2%');
  assert.equal(fmtPct(null), '–');
});

const M = {
  periodo_horas: 24,
  gerado_em: '2026-12-25T02:00:00Z',
  agente: { interacoes: 26, duracao_p50_ms: 10591, duracao_p95_ms: 19579, taxa_fonte_citada_pct: 96.2, taxa_insuficiente_pct: 15.4, erros: 1, usos_modelo_reserva: 0, tokens_entrada: 50000, tokens_saida: 2000, custo_estimado_usd: 0.0058, feedback_positivo: 2, feedback_negativo: 0 },
  supervisao: { propostas: 1, executadas: 1, recusadas: 0, expiradas: 0, mtta_mediana_s: 95, mttr_mediana_s: 126 },
  incidentes: { total: 2, recorrentes: 0 },
  incidentes_por_causa: [{ causa: 'timeout', incidentes: 1, ocorrencias: 1 }],
  agente_por_dia: [{ dia: '2026-12-24', interacoes: 26, p50_ms: 10591, p95_ms: 19579 }],
  qualidade: {},
  qualidade_historico: [],
};

test('juntarIndicadores agrega a saúde da API e tolera falha', () => {
  const j = juntarIndicadores(JSON.stringify(M), { total_execucoes: 10, total_erros: 2, taxa_sucesso_geral: 80, por_workflow: [{ workflow: '[DEMO] x' }] });
  assert.equal(j.saude.total_execucoes, 10);
  assert.equal(j.agente.interacoes, 26);
  assert.match(juntarIndicadores(M, { erro: 'API fora' }).saude.erro, /API fora/);
});

test('resumo diário cita os grupos de indicadores', () => {
  const t = textoResumoDiario(juntarIndicadores(M, { total_execucoes: 10, total_erros: 2, taxa_sucesso_geral: 80 }));
  for (const re of [/Workflows:<\/b> 10 execuções/, /Incidentes:<\/b> 2/, /p50 10,6 s/, /fonte citada 96,2%/, /MTTA 1,6 min|MTTA 2 min/, /👍 2/]) assert.match(t, re);
  assert.doesNotMatch(t, /Qualidade/);
});

test('painel HTML: autocontido, dados escapados e tabelas de acessibilidade', () => {
  const h = gerarPainel(juntarIndicadores({ ...M, incidentes_por_causa: [{ causa: '</script><b>x', incidentes: 1, ocorrencias: 1 }] }, null));
  assert.match(h, /^<!DOCTYPE html>/);
  assert.doesNotMatch(h, /<\/script><b>x/);
  assert.match(h, /chart\.umd\.min\.js/);
  assert.match(h, /Ver tabela/);
  assert.match(h, /prefers-color-scheme: dark/);
  assert.match(h, /Saúde dos workflows indisponível|Nenhuma execução/);
});

test('conjunto de referência: 15 perguntas, IDs únicos e documentos que existem na base', () => {
  assert.equal(CONJUNTO.length, 15);
  assert.equal(new Set(CONJUNTO.map((c) => c.id)).size, 15);
  const docs = ['runbooks', 'postmortems'].flatMap((d) => fs.readdirSync(path.join(RAIZ, 'n8n', 'conhecimento', d)).map((f) => f.replace(/\.md$/, '')));
  const ids = docs.map((d) => (d.startsWith('pm-') ? d : `rb-${d}`));
  for (const c of CONJUNTO.filter((x) => x.tipo === 'com_base'))
    for (const e of c.esperado) assert.ok(ids.some((i) => i.startsWith(e)), `${c.id}: ${e} não existe na base`);
});

test('pontuação por tipo de pergunta', () => {
  const [b01, , , , , , , , , , s01, , , , m01] = CONJUNTO;
  const certo = pontuar(b01, { fontes: [{ tipo: 'documento', id: 'rb-limite' }], informacao_insuficiente: false }, [], { fidelidade: 0.9 });
  assert.deepEqual(certo, { acerto_fonte: true, recusa_correta: true, usou_ferramenta_esperada: null, fidelidade: 0.9 });
  const recusou = pontuar(b01, { fontes: [], informacao_insuficiente: true }, [], { fidelidade: 1 });
  assert.deepEqual([recusou.acerto_fonte, recusou.recusa_correta], [false, false]);
  assert.equal(pontuar(s01, { informacao_insuficiente: true }, [], { fidelidade: 8 }).fidelidade, 0.8);
  assert.equal(pontuar(s01, { informacao_insuficiente: false }, [], {}).recusa_correta, false);
  const m = pontuar(m01, { informacao_insuficiente: false }, [{ ferramenta: 'metricas_workflow' }], { fidelidade: 0.2 });
  assert.deepEqual([m.usou_ferramenta_esperada, m.fidelidade], [true, null]);
  assert.deepEqual(documentosCitados([{ tipo: 'execucao', id: '1' }, { id: 'pm-04-f07' }]), ['pm-04-f07']);
});

test('resumo da rodada e texto', () => {
  const r = resumirRodada([
    { tipo: 'com_base', acerto_fonte: true, recusa_correta: true, usou_ferramenta_esperada: null, fidelidade: 1, duracao_ms: 10000 },
    { tipo: 'com_base', acerto_fonte: false, recusa_correta: false, usou_ferramenta_esperada: null, fidelidade: 0.5, duracao_ms: 12000 },
    { tipo: 'sem_base', acerto_fonte: null, recusa_correta: true, usou_ferramenta_esperada: null, fidelidade: 0.9, duracao_ms: 8000 },
    { tipo: 'metrica', acerto_fonte: null, recusa_correta: true, usou_ferramenta_esperada: true, fidelidade: null, duracao_ms: null },
  ]);
  assert.deepEqual(r, { perguntas: 4, acerto_fonte_pct: 50, recusa_correta_pct: 75, falsas_recusas: 1, ferramenta_esperada_pct: 100, fidelidade_media: 0.8, duracao_media_ms: 10000 });
  assert.match(textoAvaliacao('aval-1', r, ['b02']), /Falharam:<\/b> b02/);
  assert.match(promptJuiz(CONJUNTO[0], { resposta: 'x', evidencias: [] }, ''), /nenhum documento citado/);
});

test('regras de métricas e avaliação viram JS válido', () => {
  const js = codigoDe(['metricas.ts', 'avaliacao.ts'], 'return [CONJUNTO.length, extrairTokens({}).chamadas_modelo, gerarPainel({}).length > 1000];');
  assert.deepEqual(new Function(js)(), [15, 0, true]);
});
