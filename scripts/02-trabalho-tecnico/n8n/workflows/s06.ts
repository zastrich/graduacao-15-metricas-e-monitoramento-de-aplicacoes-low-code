/**
 * S06 — métricas do Sentinela: coleta de tokens, relatório diário e painel HTML.
 *
 * [S06-COL] Coletar tokens do agente: a cada 15 min (e antes do relatório) lê, pela API do n8n,
 *   as execuções do S04-AG ainda sem tokens e grava em agente_interacoes os tokens de entrada e
 *   saída (soma das chamadas ao Gemini) e se o modelo reserva foi usado (regras/metricas.ts).
 *
 * [S06] Métricas e painel:
 *   - todo dia às 08:05: resumo das últimas 24 h no Telegram;
 *   - GET /webhook/sentinela/painel (Basic Auth, usuário "sentinela"): painel HTML com Chart.js;
 *   - POST /webhook/sentinela/metricas (Bearer): os indicadores em JSON; com { resumo: true } envia o resumo
 *     diário ao Telegram na hora (teste do relatório sem esperar o agendamento).
 *   Indicadores = função sentinela_metricas() do Supabase (n8n/sql/006-metricas.sql) + saúde dos
 *   workflows pela API do n8n (ferramenta metricas_workflow do S02).
 */
import { add, agendar, codigo, executarComEntradas, http, RETRY, seVerdadeiro, sql, switchPorValor, telegramMsg } from '../lib/nos.ts';
import { codigoDe } from '../lib/bundle.ts';
import { cfg, Workflow } from '../lib/wf.ts';
import { CAMPOS_OPS } from './s02.ts';

const REGRAS = ['metricas.ts'];
const API = `${cfg('N8N_URL')}/api/v1`;

export function s06Coleta() {
  const wf = new Workflow('S06-COL', '[S06-COL] Coletar tokens do agente', { arquivo: 's06-coletar-tokens.json' });
  const gat = add(wf, 'Chamado pelo S06', 'execWfTrigger', { inputSource: 'passthrough' });
  const cron = add(wf, 'A cada 15 minutos', 'schedule', agendar('*/15 * * * *'));
  const pendentes = add(
    wf,
    'Interações sem tokens',
    'postgres',
    sql(`select id::text as id, execution_id from agente_interacoes
where tokens_entrada is null and execution_id is not null and criado_em > now() - interval '7 days'
order by id desc limit 40;`),
    { credenciais: ['supabase'], retry: RETRY, sempreSaida: true, executarUmaVez: true },
  );
  wf.liga(gat, pendentes).liga(cron, pendentes);
  const ha = add(wf, 'Há interações?', 'if', seVerdadeiro('={{ !!$json.id }}', 's06col:ha'));
  const api = add(
    wf,
    'API: execução do agente',
    'http',
    http({ url: `=${API}/executions/{{ $json.execution_id }}`, credPredefinida: 'n8nApi', consulta: { includeData: 'true' }, timeoutMs: 30000, respostaCompleta: true }),
    { credenciais: ['n8nApi'], retry: RETRY },
  );
  const extrair = add(
    wf,
    'Extrair tokens',
    'code',
    codigo(
      codigoDe(
        REGRAS,
        `const linhas = $('Interações sem tokens').all();
return $input.all().flatMap((it, i) => {
  const r = it.json;
  if (r.statusCode !== 200 || !r.body?.data) return [];
  return [{ json: { id: linhas[i].json.id, ...extrairTokens(r.body.data.resultData?.runData) } }];
});`,
      ),
    ),
  );
  const gravar = add(
    wf,
    'Gravar tokens',
    'postgres',
    sql(`update agente_interacoes set tokens_entrada = $2, tokens_saida = $3, usou_reserva = $4 where id = $1::bigint returning id;`, '={{ [ $json.id, $json.tokens_entrada, $json.tokens_saida, $json.usou_reserva ] }}'),
    { credenciais: ['supabase'], retry: RETRY },
  );
  const resumo = add(wf, 'Resumo da coleta', 'code', codigo(`return [{ json: { coletadas: $input.all().filter((i) => i.json.id).length } }];`), { sempreSaida: true });
  const nada = add(wf, 'Nada a coletar', 'code', codigo(`return [{ json: { coletadas: 0 } }];`));
  wf.liga(pendentes, ha);
  wf.liga(ha, api, 0).liga(ha, nada, 1);
  wf.sequencia(api, extrair, gravar, resumo);
  return wf.json();
}

export function s06() {
  const wf = new Workflow('S06', '[S06] Métricas e painel', { arquivo: 's06-metricas-painel.json' });

  const diario = add(wf, 'Todo dia às 08:05', 'schedule', agendar('5 8 * * *'));
  const painel = add(
    wf,
    'Painel (navegador)',
    'webhook',
    { httpMethod: 'GET', path: 'sentinela/painel', authentication: 'basicAuth', responseMode: 'responseNode', options: {} },
    { webhook: true, credenciais: ['painel'] },
  );
  const apiJson = add(
    wf,
    'Métricas (API)',
    'webhook',
    { httpMethod: 'POST', path: 'sentinela/metricas', authentication: 'headerAuth', responseMode: 'responseNode', options: {} },
    { webhook: true, credenciais: ['sentinela'] },
  );
  const horas = (expr: string) => `Math.min(168, Math.max(1, parseInt(${expr}, 10) || 168))`; // sem valor: 7 dias
  const dRel = add(wf, 'Destino: relatório', 'code', codigo(`return [{ json: { destino: 'telegram', coletar: true, horas: 24 } }];`));
  const dPai = add(wf, 'Destino: painel', 'code', codigo(`return [{ json: { destino: 'painel', coletar: false, horas: ${horas('$json.query?.horas')} } }];`));
  const dApi = add(wf, 'Destino: API', 'code', codigo(`const b = $json.body || {};
return [{ json: b.resumo === true ? { destino: 'telegram', coletar: true, horas: 24 } : { destino: 'json', coletar: b.coletar !== false, horas: ${horas('b.horas')} } }];`));
  wf.liga(diario, dRel).liga(painel, dPai).liga(apiJson, dApi);

  const coletar = add(wf, 'Coletar tokens antes?', 'if', seVerdadeiro('={{ $json.coletar }}', 's06:coletar'));
  const col = add(wf, 'Coletar tokens (S06-COL)', 'execWf', { source: 'database', workflowId: { __rl: true, mode: 'id', value: wf.depende('S06-COL') }, mode: 'once', options: { waitForSubWorkflow: true } }, {
    emErro: 'continuar',
    sempreSaida: true,
  });
  const params = add(
    wf,
    'Parâmetros',
    'code',
    codigo(`const n = ['Destino: relatório', 'Destino: painel', 'Destino: API'].find((x) => $(x).isExecuted);
return [{ json: { ...$(n).first().json, coletadas: $('Coletar tokens (S06-COL)').isExecuted ? ($('Coletar tokens (S06-COL)').first().json.coletadas ?? null) : null } }];`),
  );
  wf.liga(dRel, coletar).liga(dPai, coletar).liga(dApi, coletar);
  wf.liga(coletar, col, 0).liga(coletar, params, 1);
  wf.liga(col, params);

  const banco = add(wf, 'Indicadores do Supabase', 'postgres', sql('select sentinela_metricas($1::int) as m;', '={{ [ $json.horas ] }}'), { credenciais: ['supabase'], retry: RETRY });
  const saude = add(
    wf,
    'Saúde dos workflows (S02)',
    'execWf',
    executarComEntradas(wf.depende('S02-OPS'), CAMPOS_OPS, { ferramenta: 'metricas_workflow', workflow: '', horas: `={{ $('Parâmetros').first().json.horas }}` }),
    { emErro: 'continuar', sempreSaida: true },
  );
  const juntar = add(
    wf,
    'Juntar indicadores',
    'code',
    codigo(
      codigoDe(
        REGRAS,
        `const p = $('Parâmetros').first().json;
const ind = juntarIndicadores($('Indicadores do Supabase').first().json.m, $input.first().json);
ind.tokens_coletados_agora = p.coletadas;
return [{ json: { destino: p.destino, indicadores: ind } }];`,
      ),
    ),
  );
  wf.sequencia(params, banco, saude, juntar);

  const destino = add(wf, 'Destino', 'switch', switchPorValor('={{ $json.destino }}', ['telegram', 'painel', 'json'], 's06:dest'));
  wf.liga(juntar, destino);

  const txt = add(wf, 'Texto do resumo diário', 'code', codigo(codigoDe(REGRAS, `return [{ json: { texto: textoResumoDiario($input.first().json.indicadores) } }];`)));
  const tg = add(wf, 'Enviar resumo diário', 'telegram', telegramMsg(cfg('TELEGRAM_CHAT_ID'), '={{ $json.texto }}'), { credenciais: ['telegram'], retry: { tentativas: 2, esperaMs: 2000 } });
  // Quando o resumo foi pedido pelo webhook de métricas ({ resumo: true }), responde à chamada; no agendamento, não há o que responder.
  const pelaApi = add(wf, 'Pedido pela API?', 'if', seVerdadeiro("={{ $('Destino: API').isExecuted }}", 's06:api'));
  const respEnvio = add(wf, 'Responder envio', 'responderWebhook', { respondWith: 'json', responseBody: "={{ JSON.stringify({ enviado: true, texto: $('Texto do resumo diário').first().json.texto }) }}", options: {} });
  const fimAgendado = add(wf, 'Fim (agendado)', 'noOp', {});
  wf.liga(destino, txt, 0);
  wf.sequencia(txt, tg, pelaApi);
  wf.liga(pelaApi, respEnvio, 0).liga(pelaApi, fimAgendado, 1);

  const html = add(wf, 'Gerar painel HTML', 'code', codigo(codigoDe(REGRAS, `return [{ json: { html: gerarPainel($input.first().json.indicadores) } }];`)));
  const respHtml = add(wf, 'Responder painel', 'responderWebhook', {
    respondWith: 'text',
    responseBody: '={{ $json.html }}',
    options: { responseHeaders: { entries: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }, { name: 'Cache-Control', value: 'no-store' }] } },
  });
  wf.liga(destino, html, 1);
  wf.liga(html, respHtml);

  const respJson = add(wf, 'Responder JSON', 'responderWebhook', { respondWith: 'json', responseBody: '={{ JSON.stringify($json.indicadores) }}', options: {} });
  wf.liga(destino, respJson, 2);
  const outros = add(wf, 'Destino desconhecido', 'noOp', {});
  wf.liga(destino, outros, 3);
  return wf.json();
}
