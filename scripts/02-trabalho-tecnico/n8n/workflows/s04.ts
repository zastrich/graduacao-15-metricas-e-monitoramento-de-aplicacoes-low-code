/**
 * S04 — agente do Sentinela e bot investigador no Telegram.
 *
 * [S04-AG] Agente Sentinela (núcleo, sub-workflow): usado pelo bot (S04), pelo diagnóstico
 *   proativo (S03) e pelo webhook protegido POST /webhook/sentinela/perguntar (testes e clientes
 *   externos). AI Agent Gemini (principal + reserva) com memória curta no Postgres e as
 *   ferramentas de LEITURA do servidor MCP ops-tools (S02) pelo MCP Client Tool. As ferramentas
 *   solicitar_* ficam de fora: pedir uma ação é decisão do workflow, depois de validar a saída.
 *   Saída estruturada (Structured Output Parser) validada por regras/agente.ts; falha ou JSON
 *   inválido viram o padrão seguro "revisão humana". Cada resposta é gravada em agente_interacoes.
 *
 * [S04] Bot investigador: Telegram Trigger (e um webhook de teste com o mesmo formato de update)
 *   → allowlist de chat → comando rápido (sem IA), pergunta (limite por minuto → agente →
 *   pedido de ação, se sugerido → resposta com 👍/👎) ou clique de feedback.
 */
import {
  add,
  codigo,
  executarComEntradas,
  MODELO_FLASH,
  MODELO_LITE,
  modeloGemini,
  parserJson,
  RETRY,
  RETRY_IA,
  seVerdadeiro,
  sql,
  switchPorValor,
  telegramMsg,
  telegramMsgBotoes,
} from '../lib/nos.ts';
import { codigoDe } from '../lib/bundle.ts';
import { cfg, Workflow } from '../lib/wf.ts';
import { SAIDA_EXEMPLO, SISTEMA } from '../regras/agente.ts';
import { CAMPOS_OPS } from './s02.ts';
import { CAMPOS_S05 } from './s05.ts';

export const REGRAS_AGENTE = ['classificar-erro.ts', 'agente.ts'];
/** Entradas do sub-workflow do agente. */
export const CAMPOS_AGENTE = ['modo', 'origem', 'texto', 'chat_id', 'usuario', 'sessao', 'suspeita_injecao', 'incidente'] as const;
export const FERRAMENTAS_SO_ACAO = ['solicitar_reprocessamento', 'solicitar_desativacao'];

/** Botões de feedback ligados à interação gravada. */
export const BOTOES_FEEDBACK = (idExpr: string): Array<[string, string]> => [
  ['👍 Útil', `=fb:{{ ${idExpr} || 0 }}:1`],
  ['👎 Não ajudou', `=fb:{{ ${idExpr} || 0 }}:-1`],
];

/**
 * Adiciona "Ação sugerida?" → Execute Workflow S02-OPS (solicitar_*) e devolve
 * [nóIf, nóPedido]. `resultadoExpr` aponta para o item com { saida, incidente_id }.
 */
export function pedidoDeAcao(wf: Workflow, sufixo: string, resultadoExpr: string): [string, string] {
  const se = add(wf, `Ação sugerida? (${sufixo})`, 'if', seVerdadeiro(`={{ ${resultadoExpr}.saida.acao_sugerida.tipo !== 'nenhuma' }}`, `${wf.codigo}:acao`));
  const a = `${resultadoExpr}.saida.acao_sugerida`;
  const pedido = add(
    wf,
    `Registrar pedido (${sufixo})`,
    'execWf',
    executarComEntradas(wf.depende('S02-OPS'), CAMPOS_OPS, {
      ferramenta: `={{ ${a}.tipo === 'reprocessar_execucao' ? 'solicitar_reprocessamento' : 'solicitar_desativacao' }}`,
      execution_id: `={{ ${a}.execution_id || '' }}`,
      workflow: `={{ ${a}.workflow || '' }}`,
      motivo: `={{ ${a}.motivo || ${resultadoExpr}.saida.causa_provavel || '' }}`,
      incidente_id: `={{ ${resultadoExpr}.incidente_id || '' }}`,
    }),
    { emErro: 'continuar' },
  );
  wf.liga(se, pedido, 0);
  return [se, pedido];
}

// ==================================================================== núcleo do agente
export function s04Agente() {
  const wf = new Workflow('S04-AG', '[S04-AG] Agente Sentinela (núcleo)', { arquivo: 's04-agente.json' });

  const gat = add(wf, 'Chamado por S03/S04', 'execWfTrigger', {
    inputSource: 'workflowInputs',
    workflowInputs: { values: CAMPOS_AGENTE.map((name) => ({ name, type: 'any' })) },
  });
  const api = add(
    wf,
    'Pergunta pela API',
    'webhook',
    { httpMethod: 'POST', path: 'sentinela/perguntar', authentication: 'headerAuth', responseMode: 'lastNode', responseData: 'firstEntryJson', options: {} },
    { webhook: true, credenciais: ['sentinela'] },
  );

  const preparar = add(
    wf,
    'Preparar entrada',
    'code',
    codigo(
      codigoDe(
        REGRAS_AGENTE,
        `
const e = $input.first().json;
const corpo = e.body && typeof e.body === 'object' && !e.modo ? e.body : null; // veio do webhook
const ent = corpo
  ? { modo: 'pergunta', origem: corpo.origem === 'avaliacao' ? 'avaliacao' : 'api', texto: corpo.pergunta, chat_id: null, usuario: 'api',
      sessao: corpo.sessao ? 'api:' + String(corpo.sessao).slice(0, 40) : 'api:' + $execution.id }
  : e;
const modo = ent.modo === 'diagnostico' ? 'diagnostico' : 'pergunta';
let inc = ent.incidente;
if (typeof inc === 'string') { try { inc = JSON.parse(inc); } catch { inc = null; } }
const texto = String(ent.texto ?? '').trim().slice(0, LIMITES_AGENTE.textoMax);
const suspeita = modo === 'pergunta' && (ent.suspeita_injecao === true || ent.suspeita_injecao === 'true' || suspeitaInjecao(texto));
const agora = new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }) + ' (Brasília)';
const prompt = modo === 'diagnostico' ? promptDiagnostico(inc || {}, agora) : promptPergunta(texto || '(mensagem vazia)', suspeita, agora);
return [{ json: {
  modo,
  origem: ['telegram', 'proativo', 'avaliacao', 'api'].includes(ent.origem) ? ent.origem : 'api',
  pergunta: modo === 'diagnostico' ? 'Diagnóstico do incidente #' + (inc?.id ?? '?') : texto,
  chat_id: ent.chat_id ? String(ent.chat_id) : null,
  usuario: ent.usuario ? String(ent.usuario).slice(0, 80) : null,
  sessao: String(ent.sessao || modo + ':' + $execution.id).slice(0, 80),
  suspeita_injecao: suspeita,
  incidente_id: inc?.id != null ? String(inc.id) : null,
  incidente_causa: inc?.causa != null ? String(inc.causa) : null,
  prompt,
  inicio_ms: Date.now(),
} }];`,
      ),
    ),
  );
  wf.liga(gat, preparar).liga(api, preparar);

  const agente = add(
    wf,
    'Agente Sentinela',
    'agente',
    {
      promptType: 'define',
      text: '={{ $json.prompt }}',
      hasOutputParser: true,
      needsFallback: true,
      options: { systemMessage: SISTEMA, maxIterations: 8, returnIntermediateSteps: true, enableStreaming: false },
    },
    { retry: { tentativas: 2, esperaMs: RETRY_IA.esperaMs }, emErro: 'saidaErro' },
  );
  const mPrin = add(wf, 'Gemini principal', 'gemini', modeloGemini(MODELO_LITE, 0.1, 4096), { credenciais: ['gemini'] });
  const mRes = add(wf, 'Gemini reserva', 'gemini', modeloGemini(MODELO_FLASH, 0.1, 4096), { credenciais: ['gemini'] });
  const memoria = add(
    wf,
    'Memória curta (Postgres)',
    'memoriaPostgres',
    { sessionIdType: 'customKey', sessionKey: '={{ $json.sessao }}', tableName: 'n8n_chat_histories', contextWindowLength: 6 },
    { credenciais: ['supabase'] },
  );
  const mcp = add(
    wf,
    'MCP ops-tools (leitura)',
    'mcpCliente',
    {
      endpointUrl: `${cfg('N8N_URL')}/mcp/sentinela/ops`,
      serverTransport: 'httpStreamable',
      authentication: 'headerAuth',
      include: 'except',
      excludeTools: FERRAMENTAS_SO_ACAO,
      options: { timeout: 60000 },
    },
    { credenciais: ['sentinela'] },
  );
  const formato = add(wf, 'Formato da resposta', 'parser', parserJson(SAIDA_EXEMPLO, { obrigatorios: ['resposta', 'fontes', 'confianca', 'informacao_insuficiente', 'acao_sugerida'] }));
  wf.sub(mPrin, agente, 'ai_languageModel', 0);
  wf.sub(mRes, agente, 'ai_languageModel', 1);
  wf.sub(memoria, agente, 'ai_memory');
  wf.sub(mcp, agente, 'ai_tool');
  wf.sub(formato, agente, 'ai_outputParser');
  wf.liga(preparar, agente);

  const registro = (saidaExpr: string, extra: string) => `
const ent = $('Preparar entrada').first().json;
const r = $input.first().json;
${extra}
const saida = ${saidaExpr};
const duracao_ms = Date.now() - ent.inicio_ms;
const registro = {
  origem: ent.origem, modo: ent.modo, execution_id: String($execution.id), chat_id: ent.chat_id, usuario: ent.usuario,
  pergunta: ent.pergunta || '(vazia)', resposta: saida.resposta, fontes: saida.fontes, ferramentas, duracao_ms,
  confianca: saida.confianca, informacao_insuficiente: saida.informacao_insuficiente, revisao_humana: saida.revisao_humana,
  suspeita_injecao: ent.suspeita_injecao, acao_sugerida: saida.acao_sugerida, saida, modelo: '${MODELO_LITE}', erro, incidente_id: ent.incidente_id,
};
return [{ json: { registro, saida, ferramentas, duracao_ms, erro } }];`;

  const validar = add(
    wf,
    'Validar saída',
    'code',
    codigo(codigoDe(REGRAS_AGENTE, registro("normalizarSaida(r.output, { suspeita_injecao: ent.suspeita_injecao, incidente: ent.modo === 'diagnostico' ? { causa: ent.incidente_causa } : null })", 'const ferramentas = ferramentasUsadas(r.intermediateSteps);\nconst erro = null;'))),
  );
  const segura = add(
    wf,
    'Saída segura (falha do agente)',
    'code',
    codigo(
      codigoDe(
        REGRAS_AGENTE,
        registro("saidaSegura('Falha do agente: ' + erro)", "const ferramentas = [];\nconst erro = redigir(String(r.error?.message ?? r.error ?? r.message ?? 'erro desconhecido')).slice(0, 500);"),
      ),
    ),
  );
  wf.liga(agente, validar, 0).liga(agente, segura, 1);

  const gravar = add(
    wf,
    'Registrar interação',
    'postgres',
    sql(
      `insert into agente_interacoes (origem, modo, execution_id, chat_id, usuario, pergunta, resposta, fontes, ferramentas, duracao_ms, confianca,
  informacao_insuficiente, revisao_humana, suspeita_injecao, acao_sugerida, saida, modelo, erro, incidente_id)
select r.origem, r.modo, r.execution_id, r.chat_id, r.usuario, r.pergunta, r.resposta, coalesce(r.fontes, '[]'), coalesce(r.ferramentas, '[]'),
  r.duracao_ms, r.confianca, coalesce(r.informacao_insuficiente, false), coalesce(r.revisao_humana, false), coalesce(r.suspeita_injecao, false),
  r.acao_sugerida, r.saida, r.modelo, r.erro, (select id from incidentes where id::text = r.incidente_id)
from jsonb_to_record($1::jsonb) as r(origem text, modo text, execution_id text, chat_id text, usuario text, pergunta text, resposta text,
  fontes jsonb, ferramentas jsonb, duracao_ms int, confianca numeric, informacao_insuficiente boolean, revisao_humana boolean,
  suspeita_injecao boolean, acao_sugerida jsonb, saida jsonb, modelo text, erro text, incidente_id text)
returning id;`,
      '={{ [ JSON.stringify($json.registro) ] }}',
    ),
    { credenciais: ['supabase'], retry: RETRY, emErro: 'continuar', sempreSaida: true },
  );
  wf.liga(validar, gravar).liga(segura, gravar);

  const resultado = add(
    wf,
    'Resultado',
    'code',
    codigo(`const ent = $('Preparar entrada').first().json;
const v = $('Validar saída').isExecuted ? $('Validar saída').first().json : $('Saída segura (falha do agente)').first().json;
const id = $input.first().json.id;
return [{ json: {
  interacao_id: id != null ? String(id) : null,
  modo: ent.modo, origem: ent.origem, chat_id: ent.chat_id, sessao: ent.sessao, incidente_id: ent.incidente_id,
  suspeita_injecao: ent.suspeita_injecao, saida: v.saida, ferramentas: v.ferramentas, duracao_ms: v.duracao_ms, erro: v.erro,
} }];`),
  );
  wf.liga(gravar, resultado);
  return wf.json();
}

// ==================================================================== bot no Telegram
export function s04Bot() {
  const wf = new Workflow('S04', '[S04] Bot investigador (Telegram)', { arquivo: 's04-bot-telegram.json' });
  const tg = { credenciais: ['telegram' as const], retry: { tentativas: 2, esperaMs: 2000 }, emErro: 'continuar' as const };

  const gat = add(wf, 'Mensagem no Telegram', 'telegramTrigger', { updates: ['message', 'callback_query'], additionalFields: {} }, { webhook: true, credenciais: ['telegram'] });
  const teste = add(
    wf,
    'Update de teste (webhook)',
    'webhook',
    { httpMethod: 'POST', path: 'sentinela/telegram-teste', authentication: 'headerAuth', responseMode: 'lastNode', responseData: 'firstEntryJson', options: {} },
    { webhook: true, credenciais: ['sentinela'] },
  );
  const interpretar = add(
    wf,
    'Interpretar mensagem',
    'code',
    codigo(
      codigoDe(
        REGRAS_AGENTE,
        `
const j = $input.first().json;
const update = j.body && (j.body.message || j.body.callback_query || j.body.edited_message) ? j.body : j;
return [{ json: interpretarUpdate(update, listaChats('${cfg('TELEGRAM_CHAT_ID')}')) }];`,
      ),
    ),
  );
  wf.liga(gat, interpretar).liga(teste, interpretar);
  const tipo = add(wf, 'Tipo de mensagem', 'switch', switchPorValor('={{ $json.tipo }}', ['comando', 'pergunta', 'feedback', 'negado'], 's04:tipo'));
  wf.liga(interpretar, tipo);

  // ---- comandos rápidos (sem IA)
  const prepCmd = add(
    wf,
    'Preparar comando',
    'code',
    codigo(codigoDe(REGRAS_AGENTE, `const c = $input.first().json;\nconst f = ferramentaDoComando(c.comando, c.argumento);\nreturn [{ json: { ...c, ...(f || {}), consultar: !!f } }];`)),
  );
  const consultar = add(wf, 'Precisa consultar?', 'if', seVerdadeiro('={{ $json.consultar }}', 's04:consultar'));
  const ferr = add(
    wf,
    'Consultar ferramenta (comando)',
    'execWf',
    executarComEntradas(wf.depende('S02-OPS'), CAMPOS_OPS, {
      ferramenta: '={{ $json.ferramenta }}',
      workflow: '={{ $json.workflow }}',
      horas: '={{ $json.horas }}',
      dias: '={{ $json.dias }}',
    }),
    { emErro: 'continuar' },
  );
  const txtCmd = add(
    wf,
    'Texto do comando',
    'code',
    codigo(codigoDe(REGRAS_AGENTE, `const c = $('Preparar comando').first().json;\nreturn [{ json: { chat_id: c.chat_id, texto: textoComando(c.comando, $input.first().json) } }];`)),
  );
  const txtAjuda = add(wf, 'Texto de ajuda', 'code', codigo(codigoDe(REGRAS_AGENTE, `return [{ json: { chat_id: $input.first().json.chat_id, texto: TEXTO_AJUDA } }];`)));
  const respCmd = add(wf, 'Responder comando', 'telegram', telegramMsg('={{ $json.chat_id }}', '={{ $json.texto }}'), tg);
  wf.liga(tipo, prepCmd, 0);
  wf.liga(prepCmd, consultar);
  wf.liga(consultar, ferr, 0).liga(consultar, txtAjuda, 1);
  wf.sequencia(ferr, txtCmd, respCmd);
  wf.liga(txtAjuda, respCmd);

  // ---- pergunta livre → agente
  const limite = add(
    wf,
    'Mensagens no último minuto',
    'postgres',
    sql(`select count(*)::int as n from agente_interacoes where chat_id = $1 and criado_em > now() - interval '1 minute';`, '={{ [ $json.chat_id ] }}'),
    { credenciais: ['supabase'], emErro: 'continuar', sempreSaida: true },
  );
  const dentro = add(wf, 'Dentro do limite?', 'if', seVerdadeiro(`={{ Number($json.n ?? 0) < 5 }}`, 's04:limite'));
  const aguarde = add(
    wf,
    'Avisar limite',
    'telegram',
    telegramMsg(`={{ $('Interpretar mensagem').first().json.chat_id }}`, 'Muitas perguntas no último minuto. Aguarde um pouco e tente de novo.'),
    tg,
  );
  const digitando = add(
    wf,
    'Mostrar "digitando"',
    'telegram',
    { resource: 'message', operation: 'sendChatAction', chatId: `={{ $('Interpretar mensagem').first().json.chat_id }}`, action: 'typing' },
    { credenciais: ['telegram'], emErro: 'continuar' },
  );
  const P = `$('Interpretar mensagem').first().json`;
  const perguntar = add(
    wf,
    'Perguntar ao agente',
    'execWf',
    executarComEntradas(wf.depende('S04-AG'), CAMPOS_AGENTE, {
      modo: 'pergunta',
      origem: 'telegram',
      texto: `={{ ${P}.texto }}`,
      chat_id: `={{ ${P}.chat_id }}`,
      usuario: `={{ ${P}.usuario }}`,
      sessao: `=tg:{{ ${P}.chat_id }}`,
      suspeita_injecao: `={{ ${P}.suspeita_injecao }}`,
    }),
  );
  const [seAcao, pedido] = pedidoDeAcao(wf, 'bot', `$('Perguntar ao agente').first().json`);
  const montar = add(
    wf,
    'Montar resposta',
    'code',
    codigo(
      codigoDe(
        REGRAS_AGENTE,
        `
const r = $('Perguntar ao agente').first().json;
const p = $('Registrar pedido (bot)').isExecuted ? $('Registrar pedido (bot)').first().json : null;
return [{ json: { chat_id: ${P}.chat_id, interacao_id: r.interacao_id, texto: textoResposta(r.saida, p) + textoPedido(p), saida: r.saida, pedido: p } }];`,
      ),
    ),
  );
  const responder = add(wf, 'Responder pergunta', 'telegram', telegramMsgBotoes('={{ $json.chat_id }}', '={{ $json.texto }}', BOTOES_FEEDBACK('$json.interacao_id')), tg);
  wf.liga(tipo, limite, 1);
  wf.liga(limite, dentro);
  wf.liga(dentro, digitando, 0).liga(dentro, aguarde, 1);
  wf.sequencia(digitando, perguntar, seAcao);
  wf.liga(seAcao, montar, 1).liga(pedido, montar);
  wf.liga(montar, responder);
  const pedirAprov = add(wf, 'Pedir aprovação? (bot)', 'if', seVerdadeiro("={{ $('Montar resposta').first().json.pedido?.status === 'pedido_registrado' }}", 's04:aprov'));
  const s05 = add(
    wf,
    'Aprovação humana (S05)',
    'execWf',
    executarComEntradas(wf.depende('S05'), CAMPOS_S05, { pedido_id: "={{ $('Montar resposta').first().json.pedido.pedido_id }}" }, false),
    { emErro: 'continuar' },
  );
  wf.liga(responder, pedirAprov);
  const semPedido = add(wf, 'Sem pedido novo', 'noOp', {});
  wf.liga(pedirAprov, s05, 0).liga(pedirAprov, semPedido, 1);

  // ---- feedback 👍/👎
  const fb = add(
    wf,
    'Gravar feedback',
    'postgres',
    sql(`update agente_interacoes set feedback = $2, feedback_em = now() where id = $1 returning id;`, '={{ [ $json.interacao_id, $json.nota ] }}'),
    { credenciais: ['supabase'], emErro: 'continuar', sempreSaida: true },
  );
  const fbResp = add(
    wf,
    'Confirmar feedback',
    'telegram',
    {
      resource: 'callback',
      operation: 'answerQuery',
      queryId: `={{ $('Interpretar mensagem').first().json.query_id }}`,
      additionalFields: { text: `={{ $json.id ? 'Obrigado! Feedback registrado.' : 'Resposta não encontrada.' }}` },
    },
    { credenciais: ['telegram'], emErro: 'continuar' },
  );
  wf.liga(tipo, fb, 2);
  wf.liga(fb, fbResp);

  // ---- chat fora da allowlist e updates ignorados
  const negado = add(wf, 'Acesso negado', 'telegram', telegramMsg('={{ $json.chat_id }}', 'Este bot é restrito à equipe de operações.'), { credenciais: ['telegram'], emErro: 'continuar' });
  const ignorar = add(wf, 'Ignorar update', 'noOp', {});
  wf.liga(tipo, negado, 3).liga(tipo, ignorar, 4);
  return wf.json();
}
