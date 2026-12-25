/**
 * Workflows monitorados com falhas controladas (testes e vídeo).
 *
 * [DEMO] Pedidos de demonstração  — POST /webhook/sentinela/demo         (cenário 2: timeout → reprocessar)
 * [DEMO-EST] Estoque de demonstração— POST /webhook/sentinela/demo-estoque (cenário 1: credencial → desativar)
 *
 * Ambos protegidos pelo token do Sentinela. O nó "Processar …" chama a função demo_processar()
 * do Supabase (n8n/sql/005-falhas-simuladas.sql): com uma falha ativa em falhas_simuladas o nó
 * falha com a mensagem típica da causa (401, 429, 503, timeout...), e a central de erros (F14-A)
 * registra o incidente e aciona o diagnóstico (S03). Desligar a falha e reprocessar (S05) faz a
 * execução terminar com sucesso. As siglas DEMO e DEMO-EST estão na allowlist de ações (SIGLAS_PERMITIDAS).
 * Gerador de falhas: npm run n8n:falhas (falhas.ts).
 */
import { add, codigo, sql } from '../lib/nos.ts';
import { Workflow } from '../lib/wf.ts';

function workflowDemo(codigo_: string, nome: string, arquivo: string, caminho: string, entidade: string) {
  const wf = new Workflow(codigo_, nome, { arquivo });
  const gancho = add(
    wf,
    `Novo ${entidade}`,
    'webhook',
    { httpMethod: 'POST', path: caminho, authentication: 'headerAuth', responseMode: 'lastNode', responseData: 'firstEntryJson', options: {} },
    { webhook: true, credenciais: ['sentinela'] },
  );
  const processar = add(wf, `Processar ${entidade}`, 'postgres', sql('select demo_processar() as resultado;'), { credenciais: ['supabase'] });
  const fim = add(
    wf,
    `${entidade[0].toUpperCase()}${entidade.slice(1)} processado`,
    'code',
    codigo(`const p = $('Novo ${entidade}').first().json.body || {};
return [{ json: { ok: true, ${entidade}: String(p.pedido ?? p.${entidade} ?? 'sem-id').slice(0, 40), resultado: $input.first().json.resultado, processado_em: new Date().toISOString() } }];`),
  );
  wf.sequencia(gancho, processar, fim);
  return wf.json();
}

export const demo = () => workflowDemo('DEMO', '[DEMO] Pedidos de demonstração', 'demo-pedidos.json', 'sentinela/demo', 'pedido');
export const demoEstoque = () => workflowDemo('DEMO-EST', '[DEMO-EST] Estoque de demonstração', 'demo-estoque.json', 'sentinela/demo-estoque', 'item');
