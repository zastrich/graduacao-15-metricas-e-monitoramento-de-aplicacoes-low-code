/**
 * [S03] Diagnóstico proativo de incidentes.
 *
 * Gatilhos: webhook assíncrono POST /webhook/sentinela/diagnosticar-async (a central de erros F14-A
 * chama com { incidente_id } e não espera), sub-workflow e webhook protegido
 * POST /webhook/sentinela/diagnosticar { incidente_id, enviar? } (responde com o diagnóstico; testes).
 * Se um pedido de ação for registrado, chama o S05 (aprovação humana) sem esperar.
 *
 * Carrega o incidente → agente (S04-AG, modo diagnóstico: detalhar_execucao, buscar_conhecimento,
 * buscar_incidentes pelo MCP) → saída estruturada (classificação, causa provável, evidências,
 * fontes, recomendação, ação sugerida, confiança) → se houver ação sugerida, registra o pedido
 * pelo S02 (nada é executado sem aprovação) → mensagem no Telegram com 👍/👎.
 */
import { add, codigo, executarComEntradas, seVerdadeiro, sql, telegramMsgBotoes } from '../lib/nos.ts';
import { codigoDe } from '../lib/bundle.ts';
import { cfg, Workflow } from '../lib/wf.ts';
import { CAMPOS_S05 } from './s05.ts';
import { BOTOES_FEEDBACK, CAMPOS_AGENTE, pedidoDeAcao, REGRAS_AGENTE } from './s04.ts';

export const CAMPOS_S03 = ['incidente_id', 'enviar'] as const;

export function s03() {
  const wf = new Workflow('S03', '[S03] Diagnóstico proativo de incidentes', { arquivo: 's03-diagnostico.json' });

  const gat = add(wf, 'Chamado pela central de erros', 'execWfTrigger', {
    inputSource: 'workflowInputs',
    workflowInputs: { values: CAMPOS_S03.map((name) => ({ name, type: 'any' })) },
  });
  const gancho = add(
    wf,
    'Diagnóstico pela API',
    'webhook',
    { httpMethod: 'POST', path: 'sentinela/diagnosticar', authentication: 'headerAuth', responseMode: 'lastNode', responseData: 'firstEntryJson', options: {} },
    { webhook: true, credenciais: ['sentinela'] },
  );
  const assincrono = add(
    wf,
    'Diagnóstico assíncrono (F14-A)',
    'webhook',
    { httpMethod: 'POST', path: 'sentinela/diagnosticar-async', authentication: 'headerAuth', responseMode: 'onReceived', options: {} },
    { webhook: true, credenciais: ['sentinela'] },
  );
  const entrada = add(
    wf,
    'Entrada do diagnóstico',
    'code',
    codigo(`const j = $input.first().json;
const e = j.body && typeof j.body === 'object' ? j.body : j;
return [{ json: { incidente_id: String(e.incidente_id ?? '').replace(/\\D/g, ''), enviar: e.enviar !== false && e.enviar !== 'false' } }];`),
  );
  wf.liga(gat, entrada).liga(gancho, entrada).liga(assincrono, entrada);

  const carregar = add(
    wf,
    'Carregar incidente',
    'postgres',
    sql(
      `select id::text as id, workflow, no, causa, severidade, mensagem, ocorrencias, ultima_execucao_id, primeira_em, ultima_em
from incidentes where id::text = $1;`,
      '={{ [ $json.incidente_id ] }}',
    ),
    { credenciais: ['supabase'], retry: { tentativas: 2, esperaMs: 2000 }, sempreSaida: true },
  );
  const existe = add(wf, 'Incidente existe?', 'if', seVerdadeiro('={{ !!$json.id }}', 's03:existe'));
  const naoExiste = add(
    wf,
    'Incidente não encontrado',
    'code',
    codigo(`return [{ json: { erro: 'Incidente "' + $('Entrada do diagnóstico').first().json.incidente_id + '" não encontrado.', enviado: false } }];`),
  );
  wf.sequencia(entrada, carregar, existe);
  wf.liga(existe, naoExiste, 1);

  const diagnosticar = add(
    wf,
    'Diagnosticar com o agente',
    'execWf',
    executarComEntradas(wf.depende('S04-AG'), CAMPOS_AGENTE, {
      modo: 'diagnostico',
      origem: 'proativo',
      texto: '',
      incidente: '={{ JSON.stringify($json) }}',
      sessao: '=diag:{{ $json.id }}:{{ $execution.id }}',
      suspeita_injecao: '={{ false }}',
    }),
  );
  wf.liga(existe, diagnosticar, 0);

  const R = `$('Diagnosticar com o agente').first().json`;
  const [seAcao, pedido] = pedidoDeAcao(wf, 'S03', R);
  const montar = add(
    wf,
    'Montar diagnóstico',
    'code',
    codigo(
      codigoDe(
        REGRAS_AGENTE,
        `
const r = ${R};
const inc = $('Carregar incidente').first().json;
const p = $('Registrar pedido (S03)').isExecuted ? $('Registrar pedido (S03)').first().json : null;
return [{ json: {
  incidente_id: inc.id, interacao_id: r.interacao_id, enviar: $('Entrada do diagnóstico').first().json.enviar,
  texto: textoDiagnostico(r.saida, inc, p) + textoPedido(p), saida: r.saida, ferramentas: r.ferramentas, duracao_ms: r.duracao_ms, pedido: p,
} }];`,
      ),
    ),
  );
  wf.liga(diagnosticar, seAcao);
  wf.liga(seAcao, montar, 1).liga(pedido, montar);

  const enviar = add(wf, 'Enviar ao Telegram?', 'if', seVerdadeiro('={{ $json.enviar }}', 's03:enviar'));
  const tg = add(wf, 'Enviar diagnóstico', 'telegram', telegramMsgBotoes(cfg('TELEGRAM_CHAT_ID'), '={{ $json.texto }}', BOTOES_FEEDBACK('$json.interacao_id')), {
    credenciais: ['telegram'],
    retry: { tentativas: 2, esperaMs: 2000 },
    emErro: 'continuar',
  });
  const resultado = add(
    wf,
    'Resultado do diagnóstico',
    'code',
    codigo(`const m = $('Montar diagnóstico').first().json;
const t = $('Enviar diagnóstico').isExecuted ? $('Enviar diagnóstico').first().json : null;
return [{ json: { ...m, enviado: !!(t && (t.ok === true || t.message_id || t.result)), erro_envio: t && t.error ? String(t.error.message ?? t.error).slice(0, 200) : null } }];`),
  );
  wf.liga(montar, enviar);
  wf.liga(enviar, tg, 0).liga(enviar, resultado, 1);
  wf.liga(tg, resultado);

  const pedirAprov = add(wf, 'Pedir aprovação? (S03)', 'if', seVerdadeiro("={{ $json.pedido?.status === 'pedido_registrado' }}", 's03:aprov'));
  const s05 = add(
    wf,
    'Aprovação humana (S05)',
    'execWf',
    executarComEntradas(wf.depende('S05'), CAMPOS_S05, { pedido_id: '={{ $json.pedido.pedido_id }}' }, false),
    { emErro: 'continuar' },
  );
  wf.liga(resultado, pedirAprov);
  // Saída falsa num nó: o webhook (responseMode lastNode) devolve o item do último nó executado.
  const semPedido = add(wf, 'Sem pedido novo', 'noOp', {});
  wf.liga(pedirAprov, s05, 0).liga(pedirAprov, semPedido, 1);
  return wf.json();
}
