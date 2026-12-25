/**
 * [S05] Executar ação aprovada (supervisão humana).
 *
 * Gatilhos: sub-workflow (S03 e S04 chamam com { pedido_id } logo depois de registrar o pedido,
 * sem esperar) e webhook protegido POST /webhook/sentinela/aprovar { pedido_id } (reenviar).
 *
 * Pedido pendente → Telegram Send and Wait com aprovação dentro do chat (um toque; só o chat
 * autorizado pode decidir; o Telegram Trigger do S04 repassa os cliques) → registra a decisão →
 * se aprovada, revalida o estado atual (allowlist, workflow ativo, execução ainda com erro) e
 * executa pela API do n8n: retry da execução (com a versão atual do workflow) ou desativação →
 * registra o resultado em acoes_aprovacao → informa no Telegram. Sem resposta em 4 h: expirada.
 */
import { add, codigo, http, RETRY, seVerdadeiro, sql, switchPorValor, telegramMsg } from '../lib/nos.ts';
import { codigoDe } from '../lib/bundle.ts';
import { cfg, Workflow } from '../lib/wf.ts';
import { ESPERA_APROVACAO_HORAS } from '../regras/aprovacao.ts';

export const REGRAS_S05 = ['classificar-erro.ts', 'ops-ferramentas.ts', 'aprovacao.ts'];
export const CAMPOS_S05 = ['pedido_id'] as const;
const API = `${cfg('N8N_URL')}/api/v1`;
const P = `$('Carregar pedido').first().json`;

export function s05() {
  const wf = new Workflow('S05', '[S05] Executar ação aprovada', { arquivo: 's05-acao-aprovada.json' });

  const gat = add(wf, 'Pedido registrado', 'execWfTrigger', {
    inputSource: 'workflowInputs',
    workflowInputs: { values: CAMPOS_S05.map((name) => ({ name, type: 'any' })) },
  });
  const gancho = add(
    wf,
    'Reenviar pedido (API)',
    'webhook',
    { httpMethod: 'POST', path: 'sentinela/aprovar', authentication: 'headerAuth', responseMode: 'onReceived', options: {} },
    { webhook: true, credenciais: ['sentinela'] },
  );
  const entrada = add(
    wf,
    'Entrada',
    'code',
    codigo(`const j = $input.first().json;
const e = j.body && typeof j.body === 'object' ? j.body : j;
return [{ json: { pedido_id: String(e.pedido_id ?? '').replace(/\\D/g, '') } }];`),
  );
  wf.liga(gat, entrada).liga(gancho, entrada);

  const carregar = add(
    wf,
    'Carregar pedido',
    'postgres',
    sql(
      `select id::text as id, acao, alvo_workflow_id, alvo_workflow, alvo_execucao_id, motivo, solicitante, incidente_id::text as incidente_id, status, criado_em
from acoes_aprovacao where id::text = $1 and status = 'pendente';`,
      '={{ [ $json.pedido_id ] }}',
    ),
    { credenciais: ['supabase'], retry: RETRY, sempreSaida: true },
  );
  const pendente = add(wf, 'Pedido pendente?', 'if', seVerdadeiro('={{ !!$json.id }}', 's05:pendente'));
  const nada = add(wf, 'Nada a aprovar', 'noOp', {});
  wf.sequencia(entrada, carregar, pendente);
  wf.liga(pendente, nada, 1);

  const montar = add(wf, 'Montar pedido de aprovação', 'code', codigo(codigoDe(REGRAS_S05, `return [{ json: { texto: textoAprovacao($input.first().json) } }];`)));
  const pedir = add(
    wf,
    'Pedir aprovação no Telegram',
    'telegram',
    {
      resource: 'message',
      operation: 'sendAndWait',
      chatId: cfg('TELEGRAM_CHAT_ID'),
      message: '={{ $json.texto }}',
      responseType: 'approval',
      approvalOptions: { values: { approvalType: 'double', approveLabel: '✅ Aprovar', disapproveLabel: '❌ Recusar' } },
      chatApproval: true,
      approverIds: cfg('TELEGRAM_CHAT_ID'),
      unauthorizedReplyText: 'Você não está autorizado a decidir este pedido.',
      postDecisionBehavior: 'showOutcome',
      options: {
        appendAttribution: false,
        limitWaitTime: { values: { limitType: 'afterTimeInterval', resumeAmount: ESPERA_APROVACAO_HORAS, resumeUnit: 'hours' } },
      },
    },
    { credenciais: ['telegram'], retry: { tentativas: 2, esperaMs: 3000 }, webhook: true },
  );
  wf.liga(pendente, montar, 0);
  wf.liga(montar, pedir);

  const decisao = add(wf, 'Decisão', 'code', codigo(codigoDe(REGRAS_S05, `return [{ json: { ...decisaoDe($input.first().json), pedido: ${P} } }];`)));
  const gravarDecisao = add(
    wf,
    'Registrar decisão',
    'postgres',
    sql(
      `update acoes_aprovacao set status = $2, aprovador = $3, decidido_em = now() where id::text = $1 and status = 'pendente' returning id;`,
      '={{ [ $json.pedido.id, $json.status, $json.aprovador ] }}',
    ),
    { credenciais: ['supabase'], retry: RETRY, sempreSaida: true },
  );
  // Se outra execução já decidiu este pedido (ex.: aprovação enviada duas vezes), não executa de novo.
  const registrada = add(wf, 'Decisão registrada agora?', 'if', seVerdadeiro('={{ !!$json.id }}', 's05:registrada'));
  const jaDecidido = add(wf, 'Já decidido em outra execução', 'noOp', {});
  const qualDecisao = add(wf, 'Qual decisão?', 'switch', switchPorValor(`={{ $('Decisão').first().json.status }}`, ['aprovada', 'recusada', 'expirada'], 's05:dec'));
  wf.sequencia(pedir, decisao, gravarDecisao, registrada);
  wf.liga(registrada, qualDecisao, 0).liga(registrada, jaDecidido, 1);

  // ---- aprovada: revalidar e executar
  const apiWf = add(
    wf,
    'API: workflow alvo',
    'http',
    http({ url: `=${API}/workflows/{{ ${P}.alvo_workflow_id }}`, credPredefinida: 'n8nApi', timeoutMs: 20000, respostaCompleta: true }),
    { credenciais: ['n8nApi'], retry: RETRY },
  );
  const apiExec = add(
    wf,
    'API: execução alvo',
    'http',
    http({ url: `=${API}/executions/{{ ${P}.alvo_execucao_id || 0 }}`, credPredefinida: 'n8nApi', timeoutMs: 20000, respostaCompleta: true }),
    { credenciais: ['n8nApi'], retry: RETRY },
  );
  const reval = add(
    wf,
    'Revalidar pedido',
    'code',
    codigo(
      codigoDe(
        REGRAS_S05,
        `const w = $('API: workflow alvo').first().json;
const x = $input.first().json;
const v = revalidar(${P}, w.statusCode === 200 ? w.body : null, x.statusCode === 200 ? x.body : null);
return [{ json: { ...v, acao: ${P}.acao } }];`,
      ),
    ),
  );
  const ok = add(wf, 'Ainda válido?', 'if', seVerdadeiro('={{ $json.ok }}', 's05:ok'));
  const qualAcao = add(wf, 'Qual ação?', 'switch', switchPorValor('={{ $json.acao }}', ['reprocessar_execucao', 'desativar_workflow'], 's05:acao'));
  wf.liga(qualDecisao, apiWf, 0);
  wf.sequencia(apiWf, apiExec, reval, ok);
  wf.liga(ok, qualAcao, 0);

  const retry = add(
    wf,
    'API: reprocessar execução',
    'http',
    http({ metodo: 'POST', url: `=${API}/executions/{{ ${P}.alvo_execucao_id }}/retry`, credPredefinida: 'n8nApi', corpoJson: '{"loadWorkflow": true}', timeoutMs: 60000, respostaCompleta: true }),
    { credenciais: ['n8nApi'] },
  );
  const espera = add(wf, 'Aguardar reprocessamento', 'esperar', { resume: 'timeInterval', amount: 15, unit: 'seconds' });
  const apiNova = add(
    wf,
    'API: execução nova',
    'http',
    http({ url: `=${API}/executions/{{ $('API: reprocessar execução').first().json.body?.id || 0 }}`, credPredefinida: 'n8nApi', timeoutMs: 20000, respostaCompleta: true }),
    { credenciais: ['n8nApi'], retry: RETRY },
  );
  const resRep = add(
    wf,
    'Resultado do reprocessamento',
    'code',
    codigo(
      codigoDe(
        REGRAS_S05,
        `const n = $input.first().json;
return [{ json: resultadoReprocessamento($('API: reprocessar execução').first().json, n.statusCode === 200 ? n.body : null) }];`,
      ),
    ),
  );
  wf.liga(qualAcao, retry, 0);
  wf.sequencia(retry, espera, apiNova, resRep);

  const desativar = add(
    wf,
    'API: desativar workflow',
    'http',
    http({ metodo: 'POST', url: `=${API}/workflows/{{ ${P}.alvo_workflow_id }}/deactivate`, credPredefinida: 'n8nApi', timeoutMs: 30000, respostaCompleta: true }),
    { credenciais: ['n8nApi'] },
  );
  const resDes = add(wf, 'Resultado da desativação', 'code', codigo(codigoDe(REGRAS_S05, `return [{ json: resultadoDesativacao($input.first().json) }];`)));
  wf.liga(qualAcao, desativar, 1);
  wf.liga(desativar, resDes);

  const naoExec = add(wf, 'Não executar', 'code', codigo(`return [{ json: { status: 'falhou', resultado: 'Não executado: ' + $json.motivo } }];`));
  wf.liga(ok, naoExec, 1);
  wf.liga(qualAcao, naoExec, 2);

  const gravarRes = add(
    wf,
    'Registrar resultado',
    'postgres',
    sql(`update acoes_aprovacao set status = $2, resultado = $3, executado_em = now() where id::text = $1 returning id;`, `={{ [ ${P}.id, $json.status, $json.resultado ] }}`),
    { credenciais: ['supabase'], retry: RETRY, sempreSaida: true },
  );
  wf.liga(resRep, gravarRes).liga(resDes, gravarRes).liga(naoExec, gravarRes);

  const texto = add(
    wf,
    'Texto do resultado',
    'code',
    codigo(
      codigoDe(
        REGRAS_S05,
        `const d = $('Decisão').first().json;
let r = { status: d.status, resultado: 'Nenhuma ação executada.' };
if (d.status === 'aprovada') for (const n of ['Resultado do reprocessamento', 'Resultado da desativação', 'Não executar']) if ($(n).isExecuted) { r = $(n).first().json; break; }
return [{ json: { status: r.status, resultado: r.resultado, texto: textoResultado(${P}, r.status, r.resultado, d.aprovador) } }];`,
      ),
    ),
  );
  const informar = add(wf, 'Informar resultado', 'telegram', telegramMsg(cfg('TELEGRAM_CHAT_ID'), '={{ $json.texto }}'), {
    credenciais: ['telegram'],
    retry: { tentativas: 2, esperaMs: 2000 },
    emErro: 'continuar',
  });
  wf.liga(gravarRes, texto);
  wf.liga(qualDecisao, texto, 2); // expirada: avisa
  wf.liga(texto, informar);
  const recusada = add(wf, 'Recusada (mensagem já atualizada)', 'noOp', {});
  wf.liga(qualDecisao, recusada, 1).liga(qualDecisao, recusada, 3);
  return wf.json();
}
