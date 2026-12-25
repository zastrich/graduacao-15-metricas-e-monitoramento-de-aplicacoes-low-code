/**
 * Testa o servidor MCP do Sentinela (S02) como um cliente MCP externo, com o SDK oficial
 * (o mesmo protocolo que o Claude Desktop/Code usaria).
 *
 * 1. Sem token: a conexão deve ser recusada.
 * 2. Com token: lista as ferramentas e chama cada uma de leitura.
 * 3. Ações: confere recusas (central de erros, execução inexistente) e, com --pedido,
 *    registra um pedido válido de desativação e o marca como "recusada" em seguida.
 *
 * Uso: npm run n8n:testar-mcp [-- --pedido]
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import pg from 'pg';
import { lerEnv, obrigatorio } from './lib/env.ts';
import { ENV_PATH, RAIZ } from './lib/estado.ts';
import { SQL_REGISTRAR_PEDIDO } from './workflows/s02.ts';

const env = lerEnv(ENV_PATH);
const BASE = (env.N8N_URL ?? 'http://localhost:5678').replace(/\/+$/, '');
const URL_MCP = new URL(`${BASE}/mcp/sentinela/ops`);
const TOKEN = obrigatorio(env, 'SENTINELA_TOKEN');

const req = createRequire(path.join(RAIZ, 'n8n', 'instancia', 'node_modules', 'x.js'));
const { Client } = req('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = req('@modelcontextprotocol/sdk/client/streamableHttp.js');

const conectar = async (token?: string) => {
  const c = new Client({ name: 'teste-sentinela', version: '1.0.0' });
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  await c.connect(new StreamableHTTPClientTransport(URL_MCP, { requestInit: { headers } }));
  return c;
};

const texto = (r: any) => (r?.content ?? []).map((c: any) => c.text ?? '').join('\n');
const curto = (s: string, n = 600) => (s.length > n ? `${s.slice(0, n)}… (${s.length} caracteres)` : s);
let falhas = 0;
const conferir = (ok: boolean, rotulo: string) => {
  if (!ok) falhas++;
  console.log(`${ok ? '✔' : '✖'} ${rotulo}`);
};

// 1) sem token
try {
  await conectar();
  conferir(false, 'sem token deveria ser recusado');
} catch (e: any) {
  conferir(/40[13]|unauthori|forbidden|authorization data is wrong/i.test(String(e.message)), `sem token recusado (${String(e.message).slice(0, 80)})`);
}

// 2) leitura
const mcp = await conectar(TOKEN);
const { tools } = await mcp.listTools();
console.log(`\nFerramentas (${tools.length}):`);
for (const t of tools) console.log(`  - ${t.name}(${Object.keys(t.inputSchema?.properties ?? {}).join(', ')})`);
const esperadas = ['listar_execucoes', 'detalhar_execucao', 'buscar_incidentes', 'metricas_workflow', 'status_servicos', 'solicitar_reprocessamento', 'solicitar_desativacao', 'buscar_conhecimento'];
conferir(esperadas.every((n) => tools.some((t: any) => t.name === n)), 'as 8 ferramentas estão publicadas');

const chamar = async (name: string, args: Record<string, unknown>) => {
  const t0 = Date.now();
  const r = await mcp.callTool({ name, arguments: args });
  const s = texto(r);
  console.log(`\n▶ ${name} ${JSON.stringify(args)} — ${Date.now() - t0} ms${r.isError ? ' [isError]' : ''}\n${curto(s)}`);
  return { s, r };
};

const lista = await chamar('listar_execucoes', { horas: 168, limite: 5 });
conferir(/execution_id/.test(lista.s), 'listar_execucoes devolve execuções');
const idExec = lista.s.match(/"execution_id":\s*"(\d+)"/)?.[1];
if (idExec) {
  const d = await chamar('detalhar_execucao', { execution_id: idExec });
  conferir(/"nos"/.test(d.s), `detalhar_execucao resume a execução ${idExec}`);
}
const m = await chamar('metricas_workflow', { horas: 168 });
conferir(/taxa_sucesso_geral/.test(m.s), 'metricas_workflow devolve indicadores');
const inc = await chamar('buscar_incidentes', { causa: 'dados', dias: 365 });
conferir(/incidente_id/.test(inc.s), 'buscar_incidentes encontra incidentes de dados');
const st = await chamar('status_servicos', {});
conferir(/todos_ok/.test(st.s), 'status_servicos consolida os serviços');
const kb = await chamar('buscar_conhecimento', { input: 'Cannot read properties of undefined reading json depois do Switch' });
conferir(/pm-04-f07-switch-first/.test(kb.s), 'buscar_conhecimento acha o postmortem do Switch');

// 3) ações
const c1 = await chamar('solicitar_desativacao', { workflow: 'F14-A', motivo: 'teste de recusa da allowlist' });
conferir(/pedido_recusado/.test(c1.s) && /não permitida/.test(c1.s), 'desativar a central de erros é recusado');
const c2 = await chamar('solicitar_reprocessamento', { execution_id: '999999', motivo: 'teste de execução inexistente' });
conferir(/pedido_recusado/.test(c2.s) && /não encontrada/.test(c2.s), 'reprocessar execução inexistente é recusado');

if (process.argv.includes('--pedido')) {
  const p = await chamar('solicitar_desativacao', { workflow: 'F07-SLA', motivo: 'Teste automatizado do S02 (pedido será recusado em seguida)' });
  const p2 = await chamar('solicitar_desativacao', { workflow: 'F07-SLA', motivo: 'Teste automatizado do S02 (pedido repetido)' });
  const id = p.s.match(/"pedido_id":\s*"(\d+)"/)?.[1];
  conferir(/pedido_registrado|já está desativado/.test(p.s), 'pedido válido é registrado (ou recusado por já estar desativado)');
  const cli = new pg.Client({ connectionString: obrigatorio(env, 'SUPABASE_DB_URL'), ssl: { rejectUnauthorized: false } });
  await cli.connect();
  const encerrar = async (pid: string) => {
    await cli.query(`update acoes_aprovacao set status = 'recusada', aprovador = 'teste', resultado = 'pedido de teste do testar-mcp.ts', decidido_em = now() where id = $1`, [pid]);
    console.log(`Pedido #${pid} marcado como recusado (teste).`);
  };
  if (id) {
    conferir(/pedido_ja_pendente/.test(p2.s), 'pedido repetido não duplica');
    await encerrar(id);
  } else {
    // Sem workflow monitorado ativo, o caminho de gravação é testado direto no banco com o mesmo SQL do S02.
    const pedido = JSON.stringify({ acao: 'desativar_workflow', alvo_workflow_id: 'teste-sql', alvo_workflow: '[TESTE] SQL do S02', alvo_execucao_id: '', motivo: 'teste do SQL de registro', incidente_id: '' });
    const a = (await cli.query(SQL_REGISTRAR_PEDIDO, [pedido])).rows[0];
    const b = (await cli.query(SQL_REGISTRAR_PEDIDO, [pedido])).rows[0];
    conferir(a?.novo === true && b?.novo === false && String(a.id) === String(b.id), `SQL do pedido: grava (#${a?.id}) e não duplica o pendente`);
    if (a?.id) await encerrar(String(a.id));
  }
  await cli.end();
}

await mcp.close();
console.log(`\n${falhas === 0 ? 'Tudo certo.' : `${falhas} verificação(ões) falharam.`}`);
process.exitCode = falhas ? 1 : 0;
