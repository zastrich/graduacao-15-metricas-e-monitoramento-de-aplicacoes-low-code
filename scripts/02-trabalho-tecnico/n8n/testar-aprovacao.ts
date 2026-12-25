/**
 * Teste de ponta a ponta da etapa 6: falha → central de erros → diagnóstico → pedido → aprovação → ação.
 *
 * Fase 1 (automática):
 *   - DEMO sem falha responde 200;
 *   - liga a falha simulada "timeout" e chama o DEMO → execução com erro;
 *   - F14-A registra o incidente e aciona o S03 (webhook assíncrono) → diagnóstico em agente_interacoes.
 * Fase 2 (precisa de uma pessoa):
 *   - registra pelo MCP (solicitar_reprocessamento) o pedido de reprocessar a execução com erro;
 *   - desliga a falha ("causa resolvida") e chama o S05, que manda o pedido ao Telegram;
 *   - espera a decisão (até --minutos, padrão 15) e confere o resultado em acoes_aprovacao.
 *
 * Uso: npm run n8n:testar-aprovacao [-- --so-diagnostico] [--causa timeout] [--minutos 15]
 *   O F14-A só aciona o S03 na primeira ocorrência da hora do mesmo erro: para repetir o teste
 *   dentro da mesma hora, use outra causa (credencial, limite, indisponibilidade, saldo, dados).
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import pg from 'pg';
import { lerEnv, obrigatorio } from './lib/env.ts';
import { ENV_PATH, RAIZ } from './lib/estado.ts';

const env = lerEnv(ENV_PATH);
const BASE = (env.N8N_URL ?? 'http://localhost:5678').replace(/\/$/, '');
const TOKEN = obrigatorio(env, 'SENTINELA_TOKEN');
const API = { 'X-N8N-API-KEY': obrigatorio(env, 'N8N_API_KEY') };
const args = process.argv.slice(2);
const causa = args.includes('--causa') ? args[args.indexOf('--causa') + 1] : 'timeout';
const minutos = args.includes('--minutos') ? Number(args[args.indexOf('--minutos') + 1]) : 15;
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
let falhas = 0;
const conferir = (ok: boolean, msg: string) => {
  console.log(`${ok ? '✔' : '✖'} ${msg}`);
  if (!ok) falhas++;
  return ok;
};

const db = new pg.Client({ connectionString: obrigatorio(env, 'SUPABASE_DB_URL'), ssl: { rejectUnauthorized: false } });
await db.connect();
const falhaSimulada = (causa: string | null) =>
  db.query(`update falhas_simuladas set ativa = (causa = $1), atualizado_em = now()`, [causa ?? '']);
const chamarDemo = async (pedido: string) => {
  const r = await fetch(`${BASE}/webhook/sentinela/demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ pedido }),
  });
  return { status: r.status, corpo: await r.text() };
};
async function aguardar<T>(descricao: string, segundos: number, f: () => Promise<T | null>): Promise<T | null> {
  const fim = Date.now() + segundos * 1000;
  while (Date.now() < fim) {
    const v = await f();
    if (v) return v;
    await espera(3000);
  }
  console.log(`   (tempo esgotado: ${descricao})`);
  return null;
}

const wfs: any = await (await fetch(`${BASE}/api/v1/workflows?limit=250`, { headers: API })).json();
const demo = wfs.data.find((w: any) => w.name.startsWith('[DEMO]'));
if (!conferir(!!demo?.active, `workflow DEMO publicado e ativo (${demo?.id ?? '-'})`)) process.exit(1);

// ---------------------------------------------------------------- fase 1
console.log('\nFase 1: falha simulada → F14-A → S03');
await falhaSimulada(null);
const ok = await chamarDemo('teste-ok');
conferir(ok.status === 200 && /"ok":true/.test(ok.corpo), `DEMO sem falha → HTTP ${ok.status}`);

const inicio = new Date();
await falhaSimulada(causa);
const erro = await chamarDemo('teste-' + causa);
conferir(erro.status >= 500, `DEMO com falha "${causa}" → HTTP ${erro.status}`);

const exec: any = await aguardar('execução com erro', 30, async () => {
  const l: any = await (await fetch(`${BASE}/api/v1/executions?workflowId=${demo.id}&status=error&limit=1`, { headers: API })).json();
  const e = l.data?.[0];
  return e && Date.parse(e.startedAt) >= inicio.getTime() - 2000 ? e : null;
});
conferir(!!exec, `execução com erro no DEMO: ${exec?.id ?? '-'}`);

const inc: any = await aguardar('incidente', 60, async () => {
  const r = await db.query(`select id, causa, severidade, ocorrencias, ultima_execucao_id from incidentes where workflow like '[DEMO]%' and ultima_em >= $1 order by ultima_em desc limit 1`, [inicio]);
  return r.rows[0] ?? null;
});
conferir(!!inc && inc.causa === causa, `F14-A registrou o incidente #${inc?.id ?? '-'} (causa ${inc?.causa ?? '-'}, ${inc?.ocorrencias ?? '-'} ocorrência(s))`);

if (inc) {
  const diag: any = await aguardar('diagnóstico', 120, async () => {
    const r = await db.query(
      `select id, duracao_ms, confianca, fontes, acao_sugerida, erro from agente_interacoes where origem = 'proativo' and incidente_id = $1 and criado_em >= $2 order by id desc limit 1`,
      [inc.id, inicio],
    );
    return r.rows[0] ?? null;
  });
  if (!diag) {
    console.log('   Observação: o S03 só é acionado na primeira ocorrência da hora do mesmo erro (mesma regra do alerta).');
  }
  conferir(!!diag && !diag.erro, `S03 diagnosticou (interação #${diag?.id ?? '-'}, ${diag?.duracao_ms ?? '-'} ms, confiança ${diag?.confianca ?? '-'})`);
  if (diag) console.log(`   fontes: ${(diag.fontes ?? []).map((f: any) => f.id).join(', ')} | ação sugerida: ${diag.acao_sugerida?.tipo}`);
}

if (args.includes('--so-diagnostico') || !exec) {
  await falhaSimulada(null);
  await db.end();
  console.log(falhas ? `\n${falhas} verificação(ões) falharam.` : '\nTudo certo (fase 1).');
  process.exit(falhas ? 1 : 0);
}

// ---------------------------------------------------------------- fase 2
console.log('\nFase 2: pedido → aprovação humana (S05) → reprocessamento');
const req = createRequire(path.join(RAIZ, 'n8n', 'instancia', 'node_modules', 'x.js'));
const { Client } = req('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = req('@modelcontextprotocol/sdk/client/streamableHttp.js');
const mcp = new Client({ name: 'teste-aprovacao', version: '1.0.0' });
await mcp.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp/sentinela/ops`), { requestInit: { headers: { authorization: `Bearer ${TOKEN}` } } }));
const r: any = await mcp.callTool({
  name: 'solicitar_reprocessamento',
  arguments: { execution_id: String(exec.id), motivo: 'Teste da etapa 6: timeout simulado resolvido (falha desligada), reprocessar.', incidente_id: String(inc?.id ?? '') },
});
await mcp.close();
const bruto = JSON.parse(r.content?.[0]?.text ?? '{}');
const resp = Array.isArray(bruto) ? bruto[0] ?? {} : bruto;
const pedidoId = resp.pedido_id;
if (!conferir(!!pedidoId, `pedido registrado pelo MCP: #${pedidoId ?? '-'} (${resp.status ?? JSON.stringify(resp).slice(0, 120)})`)) process.exit(1);

await falhaSimulada(null);
console.log(`   falha "${causa}" desligada (causa resolvida)`);
if (resp.status === 'pedido_ja_pendente') console.log('   o S03 já tinha registrado este pedido e acionado o S05: a aprovação já está no Telegram');
else {
const aprov = await fetch(`${BASE}/webhook/sentinela/aprovar`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
  body: JSON.stringify({ pedido_id: pedidoId }),
});
conferir(aprov.status === 200, `S05 acionado → HTTP ${aprov.status}`);
}
console.log(`\n>>> Aprove o pedido #${pedidoId} no Telegram (botão "✅ Aprovar"). Aguardando até ${minutos} min...`);

const fim: any = await aguardar('decisão e execução', minutos * 60, async () => {
  const q = await db.query(`select status, aprovador, resultado, criado_em, decidido_em, executado_em from acoes_aprovacao where id = $1`, [pedidoId]);
  const p = q.rows[0];
  return p && ['executada', 'falhou', 'recusada', 'expirada'].includes(p.status) ? p : null;
});
await db.end();
if (fim) {
  const mtta = fim.decidido_em ? Math.round((Date.parse(fim.decidido_em) - Date.parse(fim.criado_em)) / 1000) : null;
  conferir(fim.status === 'executada', `pedido #${pedidoId}: ${fim.status} por ${fim.aprovador ?? '-'} (tempo até a decisão: ${mtta ?? '-'} s)`);
  console.log(`   resultado: ${fim.resultado ?? '-'}`);
} else conferir(false, `pedido #${pedidoId} sem decisão no prazo`);

console.log(falhas ? `\n${falhas} verificação(ões) falharam.` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
