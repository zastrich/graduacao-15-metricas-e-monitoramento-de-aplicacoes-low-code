/**
 * Spike da etapa 2: confere pgvector no Supabase e os embeddings do Gemini.
 * Não grava nada no banco. Uso: npx tsx 02-trabalho-tecnico/n8n/spike-rag.ts
 */
import pg from 'pg';
import { lerEnv, obrigatorio } from './lib/env.ts';
import { ENV_PATH } from './lib/estado.ts';

const env = lerEnv(ENV_PATH);
try {
  const cli = new pg.Client({ connectionString: obrigatorio(env, 'SUPABASE_DB_URL'), ssl: { rejectUnauthorized: false } });
  await cli.connect();
  const ext = await cli.query(`select name, default_version, installed_version from pg_available_extensions where name = 'vector'`);
  console.log('pgvector:', ext.rows[0] ?? 'indisponível');
  const tabs = await cli.query(`select table_name from information_schema.tables where table_schema = 'public' order by 1`);
  console.log('tabelas public:', tabs.rows.map((r) => r.table_name).join(', '));
  const cont = await cli.query(`select (select count(*) from execucoes_log) as logs, (select count(*) from incidentes) as incidentes`);
  console.log('volume:', cont.rows[0]);
  await cli.end();
  } catch (e: any) {
  console.log('banco indisponível:', String(e.message).replace(/postgres(ql)?:\/\/\S+/g, 'postgres://***'));
}

const chave = obrigatorio(env, 'GEMINI_API_KEY');
for (const dim of [undefined, 768]) {
  const t0 = Date.now();
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': chave },
    body: JSON.stringify({ content: { parts: [{ text: 'Erro 401 credencial inválida no nó Gemini do F06' }] }, ...(dim ? { outputDimensionality: dim } : {}) }),
  });
  const j: any = await r.json();
  console.log(`embedding (dim pedida ${dim ?? 'padrão'}): HTTP ${r.status}, dimensão ${j.embedding?.values?.length ?? '-'}, ${Date.now() - t0} ms`, j.error?.message ?? '');
}
