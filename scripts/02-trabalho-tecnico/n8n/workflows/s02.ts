/**
 * S02 — servidor MCP "ops-tools" do Sentinela.
 *
 * [S02] Servidor MCP ops-tools: MCP Server Trigger em /mcp/sentinela/ops (Bearer SENTINELA_TOKEN)
 *   com 8 ferramentas. Sete chamam o sub-workflow [S02] Ferramentas ops; a oitava
 *   (buscar_conhecimento) consulta direto a base vetorial kb_documentos.
 *
 * [S02] Ferramentas ops (sub-workflow): recebe { ferramenta, ...argumentos }, consulta a API
 *   do n8n e o Supabase e devolve respostas curtas e redigidas (regras/ops-ferramentas.ts).
 *   As duas ações (reprocessar, desativar) só registram um pedido em acoes_aprovacao:
 *   nada é executado sem aprovação humana (S05).
 */
import { add, codigo, http, MODELO_EMBEDDING, RETRY, seVerdadeiro, sql, switchPorValor, TABELA_KB } from '../lib/nos.ts';
import { codigoDe } from '../lib/bundle.ts';
import { cfg, Workflow } from '../lib/wf.ts';

const REGRAS = ['classificar-erro.ts', 'ops-ferramentas.ts'];
const API = `${cfg('N8N_URL')}/api/v1`;

/** Campos aceitos pelo sub-workflow (todos opcionais, exceto ferramenta). */
export const CAMPOS_OPS = ['ferramenta', 'workflow', 'status', 'horas', 'limite', 'execution_id', 'texto', 'causa', 'dias', 'motivo', 'incidente_id'] as const;

const ARGS = `$('Chamado pela ferramenta MCP').first().json`;

/**
 * Registra o pedido ($1 = JSON do pedido) sem duplicar: se já existe um pendente para a mesma
 * ação e alvo, devolve o existente com novo = false.
 */
export const SQL_REGISTRAR_PEDIDO = `with p as (
  select * from jsonb_to_record($1::jsonb) as r(acao text, alvo_workflow_id text, alvo_workflow text, alvo_execucao_id text, motivo text, incidente_id text)
), novo as (
  insert into acoes_aprovacao (acao, alvo_workflow_id, alvo_workflow, alvo_execucao_id, motivo, solicitante, incidente_id)
  select acao, alvo_workflow_id, alvo_workflow, nullif(alvo_execucao_id, ''), motivo, 'agente',
         (select id from incidentes where id::text = p.incidente_id)
  from p
  on conflict do nothing -- um pendente por ação e alvo, e um por ação e incidente (índices parciais)
  returning id, true as novo
)
select id, novo from novo
union all
select a.id, false from acoes_aprovacao a, p
where not exists (select 1 from novo) and a.status = 'pendente' and a.acao = p.acao
  and ((a.alvo_workflow_id = p.alvo_workflow_id and coalesce(a.alvo_execucao_id, '') = coalesce(nullif(p.alvo_execucao_id, ''), ''))
    or a.incidente_id::text = p.incidente_id)
limit 1;`;

export function s02Ops() {
  // Ativo (publicado): no n8n 2.x a ferramenta só executa sub-workflows publicados.
  const wf = new Workflow('S02-OPS', '[S02] Ferramentas ops', { arquivo: 's02-ferramentas-ops.json' });

  const gat = add(wf, 'Chamado pela ferramenta MCP', 'execWfTrigger', {
    inputSource: 'workflowInputs',
    workflowInputs: { values: CAMPOS_OPS.map((name) => ({ name, type: 'any' })) },
  });
  const ferramentas = [
    'listar_execucoes',
    'metricas_workflow',
    'detalhar_execucao',
    'solicitar_reprocessamento',
    'buscar_incidentes',
    'status_servicos',
    'solicitar_desativacao',
  ];
  const qual = add(wf, 'Qual ferramenta?', 'switch', switchPorValor('={{ $json.ferramenta }}', ferramentas, 's02:ferr'));
  wf.liga(gat, qual);

  // ---- listar_execucoes / metricas_workflow
  const apiWf = add(wf, 'API: workflows', 'http', http({ url: `${API}/workflows`, credPredefinida: 'n8nApi', consulta: { limit: '250' }, timeoutMs: 20000 }), {
    credenciais: ['n8nApi'],
    retry: RETRY,
    executarUmaVez: true,
  });
  const apiExec = add(wf, 'API: execuções', 'http', http({ url: `${API}/executions`, credPredefinida: 'n8nApi', consulta: { limit: '250' }, timeoutMs: 20000 }), {
    credenciais: ['n8nApi'],
    retry: RETRY,
    executarUmaVez: true,
  });
  const execs = add(
    wf,
    'Execuções e métricas',
    'code',
    codigo(
      codigoDe(
        REGRAS,
        `
const a = ${ARGS};
const workflows = ($('API: workflows').first().json.data || []).map((w) => ({ id: w.id, name: w.name, active: w.active }));
const lista = $input.first().json.data || [];
const r = a.ferramenta === 'metricas_workflow'
  ? metricasWorkflow(lista, workflows, a, Date.now())
  : listarExecucoes(lista, workflows, a, Date.now());
return [{ json: r }];`,
      ),
    ),
  );
  wf.liga(qual, apiWf, 0).liga(qual, apiWf, 1);
  wf.sequencia(apiWf, apiExec, execs);

  // ---- detalhar_execucao / solicitar_reprocessamento
  const apiUma = add(
    wf,
    'API: execução com dados',
    'http',
    http({
      url: `=${API}/executions/{{ String($json.execution_id ?? '').replace(/\\D/g, '') || '0' }}`,
      credPredefinida: 'n8nApi',
      consulta: { includeData: 'true' },
      timeoutMs: 20000,
      respostaCompleta: true,
    }),
    { credenciais: ['n8nApi'], retry: RETRY, executarUmaVez: true },
  );
  const detalhe = add(
    wf,
    'Detalhar ou validar reprocessamento',
    'code',
    codigo(
      codigoDe(
        REGRAS,
        `
const a = ${ARGS};
const resp = $input.first().json;
const exec = resp.statusCode === 200 ? resp.body : null;
if (a.ferramenta === 'detalhar_execucao') {
  return [{ json: exec ? resumirExecucao(exec) : { erro: 'Execução "' + (a.execution_id ?? '') + '" não encontrada (HTTP ' + resp.statusCode + ').' } }];
}
const v = validarReprocessamento(exec, [], a);
return [{ json: v.ok ? { pedido: v.pedido } : { pedido_recusado: true, motivo: v.recusa } }];`,
      ),
    ),
  );
  wf.liga(qual, apiUma, 2).liga(qual, apiUma, 3);
  wf.liga(apiUma, detalhe);

  // ---- buscar_incidentes
  const inc = add(
    wf,
    'Incidentes no Supabase',
    'postgres',
    sql(
      `select id, workflow, no, causa, severidade, mensagem, ocorrencias, primeira_em, ultima_em, ultima_execucao_id
from incidentes
where ($1 = '' or causa = lower($1))
  and ($2 = '' or workflow ilike '%' || $2 || '%')
  and ($3 = '' or mensagem ilike '%' || $3 || '%' or no ilike '%' || $3 || '%')
  and ultima_em > now() - make_interval(days => $4::int)
order by ultima_em desc
limit 20;`,
      `={{ [ String($json.causa ?? '').trim(), String($json.workflow ?? '').trim(), String($json.texto ?? '').trim(), String(Math.min(365, Math.max(1, parseInt($json.dias) || 30))) ] }}`,
    ),
    { credenciais: ['supabase'], retry: RETRY, sempreSaida: true, executarUmaVez: true },
  );
  const incFmt = add(
    wf,
    'Formatar incidentes',
    'code',
    codigo(codigoDe(REGRAS, `return [{ json: formatarIncidentes($input.all().map((i) => i.json), ${ARGS}) }];`)),
  );
  wf.liga(qual, inc, 4);
  wf.liga(inc, incFmt);

  // ---- status_servicos (cada checagem segue mesmo com falha)
  const cont = { retry: false as const, emErro: 'continuar' as const, sempreSaida: true, executarUmaVez: true };
  const chGemini = add(
    wf,
    'Checar Gemini',
    'http',
    http({ url: 'https://generativelanguage.googleapis.com/v1beta/models', credPredefinida: 'googlePalmApi', consulta: { pageSize: '1' }, timeoutMs: 10000, respostaCompleta: true }),
    { credenciais: ['gemini'], ...cont },
  );
  const chSupa = add(wf, 'Checar Supabase', 'postgres', sql('select 1 as ok;'), { credenciais: ['supabase'], ...cont });
  const chTg = add(wf, 'Checar Telegram', 'telegram', { resource: 'chat', operation: 'get', chatId: cfg('TELEGRAM_CHAT_ID') }, { credenciais: ['telegram'], ...cont });
  const chN8n = add(
    wf,
    'Checar API do n8n',
    'http',
    http({ url: `${API}/workflows`, credPredefinida: 'n8nApi', consulta: { limit: '1' }, timeoutMs: 10000, respostaCompleta: true }),
    { credenciais: ['n8nApi'], ...cont },
  );
  const status = add(
    wf,
    'Consolidar status',
    'code',
    codigo(
      codigoDe(
        REGRAS,
        `
const j = (n) => $(n).first().json || {};
const err = (x) => (x.error ? String(x.error.message || x.error) : '');
const g = j('Checar Gemini'), s = j('Checar Supabase'), t = j('Checar Telegram'), n = j('Checar API do n8n');
return [{ json: consolidarStatus([
  { servico: 'gemini', ok: g.statusCode === 200, detalhe: err(g) || 'HTTP ' + (g.statusCode ?? '?') },
  { servico: 'supabase', ok: Number(s.ok) === 1, detalhe: err(s) || 'select 1' },
  { servico: 'telegram', ok: !err(t) && (t.ok === true || t.id !== undefined), detalhe: err(t) || (t.ok === true || t.id !== undefined ? 'bot com acesso ao chat' : 'resposta inesperada') },
  { servico: 'n8n_api', ok: n.statusCode === 200, detalhe: err(n) || 'HTTP ' + (n.statusCode ?? '?') },
]) }];`,
      ),
    ),
  );
  wf.liga(qual, chGemini, 5);
  wf.sequencia(chGemini, chSupa, chTg, chN8n, status);

  // ---- solicitar_desativacao
  const apiWfDes = add(wf, 'API: workflows (desativação)', 'http', http({ url: `${API}/workflows`, credPredefinida: 'n8nApi', consulta: { limit: '250' }, timeoutMs: 20000 }), {
    credenciais: ['n8nApi'],
    retry: RETRY,
    executarUmaVez: true,
  });
  const valDes = add(
    wf,
    'Validar desativação',
    'code',
    codigo(
      codigoDe(
        REGRAS,
        `
const workflows = ($input.first().json.data || []).map((w) => ({ id: w.id, name: w.name, active: w.active }));
const v = validarDesativacao(workflows, ${ARGS});
return [{ json: v.ok ? { pedido: v.pedido } : { pedido_recusado: true, motivo: v.recusa } }];`,
      ),
    ),
  );
  wf.liga(qual, apiWfDes, 6);
  wf.liga(apiWfDes, valDes);

  // ---- registro do pedido (comum às duas ações)
  const temPedido = add(wf, 'Registrar pedido?', 'if', seVerdadeiro('={{ !!$json.pedido }}', 's02:pedido'));
  wf.liga(detalhe, temPedido).liga(valDes, temPedido);
  const registrar = add(
    wf,
    'Registrar pedido de aprovação',
    'postgres',
    sql(
      SQL_REGISTRAR_PEDIDO,
      `={{ [ JSON.stringify($json.pedido) ] }}`,
    ),
    { credenciais: ['supabase'], retry: RETRY, executarUmaVez: true },
  );
  const confirmar = add(
    wf,
    'Confirmar pedido',
    'code',
    codigo(`const r = $input.first().json;
const p = $('Registrar pedido?').first().json.pedido;
return [{ json: {
  status: r.novo ? 'pedido_registrado' : 'pedido_ja_pendente',
  pedido_id: String(r.id),
  acao: p.acao,
  alvo: p.alvo_workflow + (p.alvo_execucao_id ? ' (execução ' + p.alvo_execucao_id + ')' : ''),
  mensagem: 'Pedido #' + r.id + (r.novo ? ' registrado' : ' já estava pendente') + '. Nada foi executado: a ação depende de aprovação humana no Telegram.',
} }];`),
  );
  const recusado = add(wf, 'Resposta sem pedido', 'noOp', {});
  wf.liga(temPedido, registrar, 0).liga(temPedido, recusado, 1);
  wf.liga(registrar, confirmar);

  // ---- ferramenta desconhecida
  const desconhecida = add(wf, 'Ferramenta desconhecida', 'code', codigo(`return [{ json: { erro: 'Ferramenta desconhecida: ' + ($json.ferramenta ?? '') } }];`));
  wf.liga(qual, desconhecida, ferramentas.length);

  return wf.json();
}

// ------------------------------------------------------------------ servidor MCP

interface DefFerramenta {
  nome: string;
  descricao: string;
  /** campo → [descrição para a IA, tipo, padrão]. Com padrão o argumento é opcional para a IA. */
  args: Record<string, [string, 'string' | 'number', (string | number)?]>;
}

export const FERRAMENTAS: DefFerramenta[] = [
  {
    nome: 'listar_execucoes',
    descricao:
      'Lista as execuções recentes dos workflows do n8n (mais recentes primeiro), com status, início e duração. Use para ver se um fluxo está rodando ou falhando agora.',
    args: {
      workflow: ['Sigla (ex.: F07, AV-2) ou parte do nome do workflow. Vazio = todos.', 'string', ''],
      status: ['Filtro de status: error, success ou waiting. Vazio = todos.', 'string', ''],
      horas: ['Janela em horas (1 a 168). Padrão 24.', 'number', 24],
      limite: ['Máximo de execuções na resposta (1 a 50). Padrão 20.', 'number', 20],
    },
  },
  {
    nome: 'detalhar_execucao',
    descricao:
      'Mostra uma execução do n8n nó a nó: status e duração de cada nó, nó que falhou, mensagem de erro (sem segredos) e causa provável. Use para diagnosticar uma falha.',
    args: { execution_id: ['ID numérico da execução no n8n.', 'string'] },
  },
  {
    nome: 'buscar_incidentes',
    descricao:
      'Busca incidentes agrupados pela Central de Erros (tabela incidentes): workflow, nó, causa, severidade, número de ocorrências e última execução. Use para achar falhas repetidas ou parecidas.',
    args: {
      texto: ['Trecho da mensagem de erro ou nome do nó. Vazio = qualquer.', 'string', ''],
      causa: ['credencial, saldo, limite, timeout, indisponibilidade, dados ou outro. Vazio = todas.', 'string', ''],
      workflow: ['Sigla ou parte do nome do workflow. Vazio = todos.', 'string', ''],
      dias: ['Janela em dias (1 a 365). Padrão 30.', 'number', 30],
    },
  },
  {
    nome: 'metricas_workflow',
    descricao:
      'Indicadores por workflow numa janela: execuções, sucessos, erros, taxa de sucesso, duração p50/p95 e última falha. Use para perguntas sobre saúde, tendência e desempenho.',
    args: {
      workflow: ['Sigla ou parte do nome do workflow. Vazio = todos.', 'string', ''],
      horas: ['Janela em horas (1 a 168). Padrão 24.', 'number', 24],
    },
  },
  {
    nome: 'status_servicos',
    descricao: 'Verifica agora se os serviços externos respondem: Gemini, Supabase, Telegram e a API do n8n.',
    args: {},
  },
  {
    nome: 'solicitar_reprocessamento',
    descricao:
      'Pede para reprocessar uma execução que falhou. NÃO executa: registra um pedido que uma pessoa aprova ou recusa no Telegram. Só para execuções com erro de workflows monitorados e depois que a causa foi resolvida.',
    args: {
      execution_id: ['ID da execução com erro.', 'string'],
      motivo: ['Por que reprocessar, citando a evidência (incidente, runbook).', 'string'],
      incidente_id: ['ID do incidente relacionado, se houver.', 'string', ''],
    },
  },
  {
    nome: 'solicitar_desativacao',
    descricao:
      'Pede para desativar um workflow monitorado que está falhando em série. NÃO executa: registra um pedido que uma pessoa aprova ou recusa no Telegram.',
    args: {
      workflow: ['Sigla ou nome do workflow a desativar.', 'string'],
      motivo: ['Por que desativar, citando a evidência (incidente, runbook).', 'string'],
      incidente_id: ['ID do incidente relacionado, se houver.', 'string', ''],
    },
  },
];

export const INSTRUCOES_MCP = `Ferramentas de operação das automações n8n (projeto Sentinela).
Leitura: listar_execucoes, detalhar_execucao, buscar_incidentes, metricas_workflow, status_servicos e buscar_conhecimento (runbooks e postmortems).
Ações: solicitar_reprocessamento e solicitar_desativacao apenas registram um pedido; a execução depende de aprovação humana no Telegram.
Cite sempre os IDs (execução, incidente, documento) usados na resposta.`;

const fromAI = (campo: string, descricao: string, tipo: string, padrao?: string | number) =>
  `={{ $fromAI('${campo}', ${JSON.stringify(descricao)}, '${tipo}'${padrao === undefined ? '' : `, ${JSON.stringify(padrao)}`}) }}`;

export function s02() {
  const wf = new Workflow('S02', '[S02] Servidor MCP ops-tools', { arquivo: 's02-servidor-mcp.json' });
  const mcp = add(
    wf,
    'Servidor MCP ops-tools',
    'mcpTrigger',
    { authentication: 'headerAuth', path: 'sentinela/ops', instructions: INSTRUCOES_MCP },
    { webhook: true, credenciais: ['sentinela'] },
  );
  const idOps = wf.depende('S02-OPS');

  for (const f of FERRAMENTAS) {
    const valor: Record<string, string> = { ferramenta: f.nome };
    for (const [campo, [desc, tipo, padrao]] of Object.entries(f.args)) valor[campo] = fromAI(campo, desc, tipo, padrao);
    const no = add(wf, f.nome, 'toolWorkflow', {
      description: f.descricao,
      source: 'database',
      workflowId: { __rl: true, mode: 'id', value: idOps },
      workflowInputs: {
        mappingMode: 'defineBelow',
        value: valor,
        matchingColumns: [],
        schema: CAMPOS_OPS.map((c) => ({ id: c, displayName: c, required: false, defaultMatch: false, display: true, type: 'any', canBeUsedToMatch: true, removed: !(c in valor) })),
        attemptToConvertTypes: false,
        convertFieldsToString: false,
      },
    });
    wf.sub(no, mcp, 'ai_tool');
  }

  const kb = add(
    wf,
    'buscar_conhecimento',
    'pgvector',
    {
      mode: 'retrieve-as-tool',
      toolDescription:
        'Busca na base de conhecimento (runbooks por causa de erro e postmortems dos defeitos já corrigidos). Use a mensagem de erro, o nó ou o sintoma como consulta. Cada trecho traz documento_id, tipo, causa e seção para citar como fonte.',
      tableName: TABELA_KB,
      topK: 8,
      includeDocumentMetadata: true,
      options: {},
    },
    { credenciais: ['supabase'] },
  );
  const emb = add(wf, 'Embeddings Gemini (consulta)', 'embeddingsGemini', { modelName: MODELO_EMBEDDING }, { credenciais: ['gemini'] });
  wf.sub(emb, kb, 'ai_embedding');
  wf.sub(kb, mcp, 'ai_tool');
  return wf.json();
}
