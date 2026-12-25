/**
 * Gerador de falhas controladas para os workflows de demonstração (DEMO e DEMO-EST).
 *
 *   npm run n8n:falhas                                 lista as causas e qual está ativa
 *   npm run n8n:falhas -- ligar <causa>                liga uma causa (desliga as outras)
 *   npm run n8n:falhas -- desligar                     desliga todas
 *   npm run n8n:falhas -- disparar <causa> [n] [--alvo demo|estoque] [--manter]
 *        liga a causa, chama o workflow n vezes (padrão 1) e desliga a falha no fim
 *        (com --manter, deixa ligada: útil para o reprocessamento falhar de novo)
 *
 * Causas: credencial, limite, indisponibilidade, saldo, dados, timeout (n8n/sql/005-falhas-simuladas.sql).
 * Cada chamada com falha vira execução com erro → F14-A (incidente, alerta) → S03 (diagnóstico).
 */
import pg from 'pg';
import { lerEnv, obrigatorio } from './lib/env.ts';
import { ENV_PATH } from './lib/estado.ts';

export const CAUSAS_SIMULADAS = ['credencial', 'limite', 'indisponibilidade', 'saldo', 'dados', 'timeout'] as const;
export const ALVOS_DEMO = { demo: 'sentinela/demo', estoque: 'sentinela/demo-estoque' } as const;

export async function ligarFalha(db: pg.Client, causa: string | null) {
  if (causa && !CAUSAS_SIMULADAS.includes(causa as any)) throw new Error(`Causa desconhecida: ${causa} (use ${CAUSAS_SIMULADAS.join(', ')})`);
  await db.query(`update falhas_simuladas set ativa = (causa = $1), atualizado_em = now()`, [causa ?? '']);
}

export async function chamarDemo(base: string, token: string, alvo: keyof typeof ALVOS_DEMO, id: string) {
  const r = await fetch(`${base}/webhook/${ALVOS_DEMO[alvo]}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ pedido: id, item: id }),
  });
  return { status: r.status, corpo: await r.text() };
}

const principal = process.argv[1]?.replace(/\\/g, '/').endsWith('/falhas.ts');
if (principal) {
  const env = lerEnv(ENV_PATH);
  const BASE = (env.N8N_URL ?? 'http://localhost:5678').replace(/\/$/, '');
  const args = process.argv.slice(2);
  const [cmd = 'listar', causa, n] = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--alvo');
  const alvo = (args.includes('--alvo') ? args[args.indexOf('--alvo') + 1] : 'demo') as keyof typeof ALVOS_DEMO;
  const db = new pg.Client({ connectionString: obrigatorio(env, 'SUPABASE_DB_URL'), ssl: { rejectUnauthorized: false } });
  await db.connect();
  try {
    if (cmd === 'ligar') await ligarFalha(db, causa);
    else if (cmd === 'desligar') await ligarFalha(db, null);
    else if (cmd === 'disparar') {
      if (!(alvo in ALVOS_DEMO)) throw new Error(`Alvo desconhecido: ${alvo} (use demo ou estoque)`);
      await ligarFalha(db, causa);
      const vezes = Math.min(10, Math.max(1, Number(n) || 1));
      for (let i = 1; i <= vezes; i++) {
        const r = await chamarDemo(BASE, obrigatorio(env, 'SENTINELA_TOKEN'), alvo, `falha-${causa}-${Date.now()}-${i}`);
        console.log(`${r.status >= 500 ? '✔' : '✖'} chamada ${i}/${vezes} ao ${alvo}: HTTP ${r.status}`);
      }
      if (!args.includes('--manter')) await ligarFalha(db, null);
    } else if (cmd !== 'listar') throw new Error(`Comando desconhecido: ${cmd}`);
    const r = await db.query(`select causa, ativa, mensagem from falhas_simuladas order by causa`);
    for (const l of r.rows) console.log(`${l.ativa ? '●' : '○'} ${l.causa.padEnd(18)} ${l.mensagem}`);
  } finally {
    await db.end();
  }
}
