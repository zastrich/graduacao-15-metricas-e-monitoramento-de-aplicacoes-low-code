/**
 * Regras do S06 (métricas, relatório diário e painel HTML).
 * Sem dependências externas: embutido nos Code nodes do n8n.
 */

// ---------------------------------------------------------------- tokens do agente

/**
 * Soma os tokens dos modelos do agente numa execução do S04-AG (runData da API com includeData).
 * Cada chamada ao modelo traz json.tokenUsage { promptTokens, completionTokens }.
 * O modelo reserva conta como "usado" se tiver alguma chamada sem erro.
 */
export function extrairTokens(runData: any, nosPrincipal = ['Gemini principal'], nosReserva = ['Gemini reserva']) {
  let entrada = 0;
  let saida = 0;
  let chamadas = 0;
  let reserva = false;
  for (const no of [...nosPrincipal, ...nosReserva]) {
    for (const run of runData?.[no] ?? []) {
      const itens = run?.data?.ai_languageModel?.[0] ?? [];
      for (const it of itens) {
        const u = it?.json?.tokenUsage ?? it?.json?.response?.tokenUsage;
        if (!u) continue;
        entrada += Number(u.promptTokens ?? 0);
        saida += Number(u.completionTokens ?? 0);
        chamadas++;
      }
      if (nosReserva.includes(no) && !run?.error && itens.length) reserva = true;
    }
  }
  return { tokens_entrada: entrada, tokens_saida: saida, chamadas_modelo: chamadas, usou_reserva: reserva };
}

// ---------------------------------------------------------------- formatação

export const fmtDuracao = (ms: unknown): string => {
  const n = Number(ms);
  if (ms === null || ms === undefined || !Number.isFinite(n)) return '–';
  if (n < 1000) return `${Math.round(n)} ms`;
  if (n < 60000) return `${(n / 1000).toFixed(1).replace('.', ',')} s`;
  if (n < 3600000) return `${Math.round(n / 60000)} min`;
  return `${(n / 3600000).toFixed(1).replace('.', ',')} h`;
};
export const fmtPct = (v: unknown): string => (v === null || v === undefined || !Number.isFinite(Number(v)) ? '–' : `${String(Number(v)).replace('.', ',')}%`);
export const fmtNum = (v: unknown): string => (v === null || v === undefined || !Number.isFinite(Number(v)) ? '–' : Number(v).toLocaleString('pt-BR'));
const esc = (t: unknown) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Junta os indicadores do Supabase (sentinela_metricas) com a saúde dos workflows (API do n8n, S02). */
export function juntarIndicadores(banco: any, saude: any) {
  const m = typeof banco === 'string' ? JSON.parse(banco) : banco ?? {};
  return {
    ...m,
    saude: saude && !saude.erro
      ? {
          total_execucoes: saude.total_execucoes ?? 0,
          total_erros: saude.total_erros ?? 0,
          taxa_sucesso_geral: saude.taxa_sucesso_geral ?? null,
          por_workflow: (saude.por_workflow ?? []).slice(0, 20),
        }
      : { erro: saude?.erro ?? 'Saúde dos workflows indisponível.' },
  };
}

/** Resumo diário para o Telegram (HTML). */
export function textoResumoDiario(m: any): string {
  const a = m.agente ?? {};
  const s = m.supervisao ?? {};
  const q = m.qualidade ?? {};
  const i = m.incidentes ?? {};
  const sa = m.saude ?? {};
  const causas = (m.incidentes_por_causa ?? []).map((c: any) => `${esc(c.causa)} ${c.incidentes}`).join(', ') || 'nenhum';
  const linhas = [
    `📊 <b>Sentinela · resumo (${m.periodo_horas ?? 24} h)</b>`,
    '',
    `<b>Workflows:</b> ${fmtNum(sa.total_execucoes)} execuções, ${fmtNum(sa.total_erros)} erro(s), sucesso ${fmtPct(sa.taxa_sucesso_geral)}`,
    `<b>Incidentes:</b> ${fmtNum(i.total)} (${fmtNum(i.recorrentes)} recorrente(s)) · ${causas}`,
    `<b>Agente:</b> ${fmtNum(a.interacoes)} respostas · p50 ${fmtDuracao(a.duracao_p50_ms)} · p95 ${fmtDuracao(a.duracao_p95_ms)}`,
    `   fonte citada ${fmtPct(a.taxa_fonte_citada_pct)} · insuficiente ${fmtPct(a.taxa_insuficiente_pct)} · erros ${fmtNum(a.erros)} · reserva ${fmtNum(a.usos_modelo_reserva)}`,
    `   tokens ${fmtNum((a.tokens_entrada ?? 0) + (a.tokens_saida ?? 0))} · custo estimado US$ ${String(a.custo_estimado_usd ?? 0).replace('.', ',')} · 👍 ${fmtNum(a.feedback_positivo)} 👎 ${fmtNum(a.feedback_negativo)}`,
    `<b>Supervisão:</b> ${fmtNum(s.propostas)} pedido(s) · ${fmtNum(s.executadas)} executado(s) · ${fmtNum(s.recusadas)} recusado(s) · ${fmtNum(s.expiradas)} expirado(s) · MTTA ${fmtDuracao((s.mtta_mediana_s ?? null) === null ? null : s.mtta_mediana_s * 1000)} · MTTR ${fmtDuracao((s.mttr_mediana_s ?? null) === null ? null : s.mttr_mediana_s * 1000)}`,
  ];
  if (q.rodada)
    linhas.push(`<b>Qualidade (S07):</b> acerto de fonte ${fmtPct(q.acerto_fonte_pct)} · recusa correta ${fmtPct(q.recusa_correta_pct)} · fidelidade ${String(q.fidelidade_media ?? '–').replace('.', ',')}`);
  return linhas.join('\n');
}

// ---------------------------------------------------------------- painel HTML

/** Painel HTML autocontido (Chart.js via CDN). Os dados entram como JSON escapado. */
export function gerarPainel(m: any): string {
  const dados = JSON.stringify(m).replace(/</g, '\\u003c');
  const a = m.agente ?? {};
  const s = m.supervisao ?? {};
  const q = m.qualidade ?? {};
  const i = m.incidentes ?? {};
  const sa = m.saude ?? {};
  const tile = (rotulo: string, valor: string, nota = '') =>
    `<div class="tile"><div class="tile-label">${esc(rotulo)}</div><div class="tile-value">${esc(valor)}</div>${nota ? `<div class="tile-note">${esc(nota)}</div>` : ''}</div>`;
  const ms = (seg: unknown) => (seg === null || seg === undefined ? null : Number(seg) * 1000);
  const linhasSaude = (sa.por_workflow ?? [])
    .map((w: any) => `<tr><td>${esc(w.workflow)}</td><td class="n">${fmtNum(w.execucoes)}</td><td class="n">${fmtNum(w.erro)}</td><td class="n">${fmtPct(w.taxa_sucesso)}</td><td class="n">${fmtDuracao(w.duracao_p50_ms)}</td><td class="n">${fmtDuracao(w.duracao_p95_ms)}</td></tr>`)
    .join('');
  const linhasQual = (m.qualidade_historico ?? [])
    .map((r: any) => `<tr><td>${esc(r.rodada)}</td><td class="n">${fmtNum(r.perguntas)}</td><td class="n">${fmtPct(r.acerto_fonte_pct)}</td><td class="n">${fmtPct(r.recusa_correta_pct)}</td><td class="n">${String(r.fidelidade_media ?? '–').replace('.', ',')}</td></tr>`)
    .join('');
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sentinela · painel de métricas</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>
<style>
.viz-root { color-scheme: light; --surface-0:#f6f6f4; --surface-1:#ffffff; --border:#e3e3e0; --grid:#ececea;
  --text-primary:#191919; --text-secondary:#666666; --series-1:#257de0; --good:#0aac23; --critical:#dc3c3d; }
@media (prefers-color-scheme: dark) { .viz-root { color-scheme: dark; --surface-0:#111111; --surface-1:#191919; --border:#2c2c2c; --grid:#262626;
  --text-primary:#efefef; --text-secondary:#9c9c9c; --series-1:#338ced; --good:#0aac23; --critical:#dc3c3d; } }
* { box-sizing: border-box; }
body { margin:0; font:14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.viz-root { background:var(--surface-0); color:var(--text-primary); min-height:100vh; padding:24px; }
header { display:flex; justify-content:space-between; align-items:baseline; flex-wrap:wrap; gap:8px; margin-bottom:20px; }
h1 { font-size:20px; margin:0; } h2 { font-size:15px; margin:0 0 12px; }
.meta { color:var(--text-secondary); font-size:12px; }
.grid { display:grid; gap:16px; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); margin-bottom:16px; }
.cards { display:grid; gap:16px; grid-template-columns:repeat(auto-fit, minmax(340px, 1fr)); margin-bottom:16px; }
.tile, .card { background:var(--surface-1); border:1px solid var(--border); border-radius:10px; padding:14px 16px; }
.tile-label { color:var(--text-secondary); font-size:12px; }
.tile-value { font-size:22px; white-space:nowrap; font-weight:600; margin-top:2px; font-variant-numeric:tabular-nums; }
.tile-note { color:var(--text-secondary); font-size:12px; margin-top:2px; }
.chart { position:relative; height:220px; }
table { width:100%; border-collapse:collapse; font-size:13px; }
th, td { text-align:left; padding:6px 8px; border-bottom:1px solid var(--grid); }
th { color:var(--text-secondary); font-weight:500; } td.n, th.n { text-align:right; font-variant-numeric:tabular-nums; }
details { margin-top:8px; color:var(--text-secondary); font-size:12px; } summary { cursor:pointer; }
.section-title { margin:24px 0 10px; font-size:13px; color:var(--text-secondary); text-transform:uppercase; letter-spacing:.04em; }
</style>
</head>
<body>
<div class="viz-root">
<header>
  <h1>Sentinela · painel de métricas</h1>
  <div class="meta">Janela de ${esc(m.periodo_horas)} h · gerado em ${esc(new Date(m.gerado_em ?? Date.now()).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }))}</div>
</header>

<div class="section-title">Saúde dos fluxos e incidentes</div>
<div class="grid">
  ${tile('Execuções', fmtNum(sa.total_execucoes), `${fmtNum(sa.total_erros)} com erro`)}
  ${tile('Taxa de sucesso', fmtPct(sa.taxa_sucesso_geral))}
  ${tile('Incidentes', fmtNum(i.total), `${fmtNum(i.recorrentes)} recorrente(s)`)}
  ${tile('MTTA (mediana)', fmtDuracao(ms(s.mtta_mediana_s)), 'pedido → decisão humana')}
  ${tile('MTTR (mediana)', fmtDuracao(ms(s.mttr_mediana_s)), 'incidente → ação executada')}
</div>

<div class="section-title">Agente</div>
<div class="grid">
  ${tile('Respostas', fmtNum(a.interacoes))}
  ${tile('Tempo p50 / p95', `${fmtDuracao(a.duracao_p50_ms)} / ${fmtDuracao(a.duracao_p95_ms)}`)}
  ${tile('Com fonte citada', fmtPct(a.taxa_fonte_citada_pct))}
  ${tile('Informação insuficiente', fmtPct(a.taxa_insuficiente_pct))}
  ${tile('Tokens por resposta', fmtNum(a.tokens_medios_por_resposta), `custo estimado US$ ${String(a.custo_estimado_usd ?? 0).replace('.', ',')}`)}
  ${tile('Erros · reserva', `${fmtNum(a.erros)} · ${fmtNum(a.usos_modelo_reserva)}`, 'falhas do agente · uso do modelo reserva')}
  ${tile('Feedback', `👍 ${fmtNum(a.feedback_positivo)} · 👎 ${fmtNum(a.feedback_negativo)}`)}
</div>

<div class="cards">
  <div class="card"><h2>Respostas do agente por dia</h2><div class="chart"><canvas id="g-dia" role="img" aria-label="Respostas do agente por dia"></canvas></div>
    <details><summary>Ver tabela</summary><table id="t-dia"></table></details></div>
  <div class="card"><h2>Incidentes por causa</h2><div class="chart"><canvas id="g-causa" role="img" aria-label="Incidentes por causa"></canvas></div>
    <details><summary>Ver tabela</summary><table id="t-causa"></table></details></div>
  <div class="card"><h2>Supervisão humana: pedidos de ação</h2><div class="chart"><canvas id="g-sup" role="img" aria-label="Pedidos de ação por desfecho"></canvas></div>
    <details><summary>Ver tabela</summary><table id="t-sup"></table></details></div>
</div>

<div class="section-title">Qualidade das respostas (S07)</div>
<div class="grid">
  ${tile('Acerto de fonte', fmtPct(q.acerto_fonte_pct), 'documento esperado citado')}
  ${tile('Recusa correta', fmtPct(q.recusa_correta_pct), q.rodada ? `${fmtNum(q.falsas_recusas)} falsa(s) recusa(s)` : 'recusa só sem base')}
  ${tile('Fidelidade média', String(q.fidelidade_media ?? '–').replace('.', ','), 'IA como juíza, 0 a 1')}
  ${tile('Última rodada', q.rodada ? `${fmtNum(q.perguntas)} perguntas` : 'nenhuma', q.rodada ? String(q.rodada) : '')}
</div>
<div class="cards">
  <div class="card"><h2>Rodadas de avaliação</h2>
    <table><thead><tr><th>Rodada</th><th class="n">Perguntas</th><th class="n">Acerto de fonte</th><th class="n">Recusa correta</th><th class="n">Fidelidade</th></tr></thead><tbody>${linhasQual || '<tr><td colspan="5">Nenhuma rodada ainda.</td></tr>'}</tbody></table></div>
  <div class="card"><h2>Workflows (API do n8n)</h2>
    <table><thead><tr><th>Workflow</th><th class="n">Exec.</th><th class="n">Erros</th><th class="n">Sucesso</th><th class="n">p50</th><th class="n">p95</th></tr></thead><tbody>${linhasSaude || '<tr><td colspan="6">Nenhuma execução na janela.</td></tr>'}</tbody></table></div>
</div>
</div>
<script>
const M = ${dados};
const css = (v) => getComputedStyle(document.querySelector('.viz-root')).getPropertyValue(v).trim();
function tabela(id, cab, linhas) {
  document.getElementById(id).innerHTML = '<thead><tr>' + cab.map((c, i) => '<th' + (i ? ' class="n"' : '') + '>' + c + '</th>').join('') + '</tr></thead><tbody>' +
    linhas.map((l) => '<tr>' + l.map((v, i) => '<td' + (i ? ' class="n"' : '') + '>' + v + '</td>').join('') + '</tr>').join('') + '</tbody>';
}
function barras(id, rotulos, valores, opc = {}) {
  if (!window.Chart) return;
  new Chart(document.getElementById(id), {
    type: 'bar',
    data: { labels: rotulos, datasets: [{ label: opc.nome || '', data: valores, backgroundColor: opc.cores || css('--series-1'), borderRadius: 4, borderSkipped: 'start', maxBarThickness: 28, categoryPercentage: 0.7 }] },
    options: { indexAxis: opc.horizontal ? 'y' : 'x', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false },
      tooltip: { callbacks: { label: (c) => ' ' + (opc.nome ? opc.nome + ': ' : '') + c.formattedValue } } },
      scales: { x: { grid: { display: !!opc.horizontal, color: css('--grid') }, ticks: { color: css('--text-secondary'), precision: 0, maxRotation: 0, autoSkip: false, font: { size: 11 } }, border: { display: false } },
                y: { grid: { display: !opc.horizontal, color: css('--grid') }, ticks: { color: css('--text-secondary'), precision: 0 }, border: { display: false }, beginAtZero: true } } },
  });
}
const dias = M.agente_por_dia || [];
barras('g-dia', dias.map((d) => d.dia.slice(5).split('-').reverse().join('/')), dias.map((d) => d.interacoes), { nome: 'Respostas' });
tabela('t-dia', ['Dia', 'Respostas', 'p50 (ms)', 'p95 (ms)'], dias.map((d) => [d.dia, d.interacoes, d.p50_ms, d.p95_ms]));
const causas = M.incidentes_por_causa || [];
barras('g-causa', causas.map((c) => c.causa), causas.map((c) => c.incidentes), { nome: 'Incidentes', horizontal: true });
tabela('t-causa', ['Causa', 'Incidentes', 'Ocorrências'], causas.map((c) => [c.causa, c.incidentes, c.ocorrencias]));
const s = M.supervisao || {};
const sup = [['Propostos', s.propostas], ['Executados', s.executadas], ['Falharam', s.falharam], ['Recusados', s.recusadas], ['Expirados', s.expiradas], ['Pendentes', s.pendentes]];
barras('g-sup', sup.map((x) => x[0]), sup.map((x) => x[1] || 0), { nome: 'Pedidos' });
tabela('t-sup', ['Desfecho', 'Pedidos'], sup.map((x) => [x[0], x[1] || 0]));
</script>
</body>
</html>`;
}
