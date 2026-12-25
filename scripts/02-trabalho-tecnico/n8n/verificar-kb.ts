/**
 * Confere a base vetorial (kb_documentos) no Supabase sem deixar dados:
 * extensão vector, tipo da coluna e uma busca por similaridade real com
 * embeddings do Gemini, dentro de uma transação desfeita no final.
 * Com a base já indexada pelo S01, também faz perguntas de exemplo sobre os
 * dados reais (só leitura) e mostra os 3 trechos mais próximos de cada uma.
 * Uso: npm run n8n:verificar-kb
 */
import pg from 'pg';
import { lerEnv, obrigatorio } from './lib/env.ts';
import { ENV_PATH } from './lib/estado.ts';

const env = lerEnv(ENV_PATH);
const chave = obrigatorio(env, 'GEMINI_API_KEY');

async function embedding(texto: string): Promise<number[]> {
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': chave },
    body: JSON.stringify({ content: { parts: [{ text: texto }] } }),
  });
  const j: any = await r.json();
  if (!r.ok) throw new Error(`Gemini HTTP ${r.status}: ${j.error?.message ?? ''}`);
  return j.embedding.values;
}

const vetor = (v: number[]) => `[${v.join(',')}]`;

const cli = new pg.Client({ connectionString: obrigatorio(env, 'SUPABASE_DB_URL'), ssl: { rejectUnauthorized: false } });
await cli.connect();
try {
  const ext = await cli.query(`select extversion, extnamespace::regnamespace as schema from pg_extension where extname = 'vector'`);
  console.log('Extensão vector:', ext.rows[0] ?? 'NÃO INSTALADA');
  const col = await cli.query(
    `select format_type(atttypid, atttypmod) as tipo from pg_attribute where attrelid = 'kb_documentos'::regclass and attname = 'embedding'`,
  );
  console.log('Coluna embedding:', col.rows[0]?.tipo);
  const total = await cli.query(`select count(*)::int as n from kb_documentos`);
  console.log('Trechos na base:', total.rows[0].n);

  const docs = [
    { text: 'Runbook: erro 401 no nó Gemini indica chave inválida ou expirada; renovar a credencial no n8n.', metadata: { tipo: 'runbook', teste: true } },
    { text: 'Runbook: o Gmail Trigger parou de disparar; verificar o token OAuth e a cota da API do Gmail.', metadata: { tipo: 'runbook', teste: true } },
  ];
  await cli.query('begin');
  for (const d of docs) {
    await cli.query(`insert into kb_documentos (text, metadata, embedding) values ($1, $2, $3::vector)`, [d.text, d.metadata, vetor(await embedding(d.text))]);
  }
  const t0 = Date.now();
  const consulta = await embedding('O agente de IA está falhando com credencial inválida, o que faço?');
  const r = await cli.query(
    `select text, round((1 - (embedding <=> $1::vector))::numeric, 3) as similaridade
       from kb_documentos where metadata->>'teste' = 'true' order by embedding <=> $1::vector limit 2`,
    [vetor(consulta)],
  );
  console.log(`Busca por similaridade (${Date.now() - t0} ms):`);
  for (const l of r.rows) console.log(`  ${l.similaridade}  ${l.text.slice(0, 70)}…`);
  await cli.query('rollback');
  console.log('Transação desfeita: nenhum dado de teste ficou na base.');

  if (total.rows[0].n > 0) {
    const perguntas: Array<[string, string[]]> = [
      ['O F07 deu "Cannot read properties of undefined (reading json)" depois do Switch', ['pm-04-f07-switch-first', 'pm-05-av2-switch-first']],
      ['Um formulário do n8n responde 401 quando chamo por script, mas no navegador funciona', ['pm-08-form-ignorebots']],
      ['O Gemini está devolvendo 503 model overloaded', ['rb-indisponibilidade', 'pm-07-gemini-503-tokens']],
      ['Reembolso aprovado e e-mail enviado, mas a linha não apareceu na planilha', ['pm-09-f06-sheets-concorrencia']],
      ['A chave do Gemini expirou e vários fluxos falham no nó de IA', ['rb-credencial']],
    ];
    let acertos = 0;
    console.log('\nPerguntas sobre a base real (top 3):');
    for (const [pergunta, esperados] of perguntas) {
      const q = vetor(await embedding(pergunta));
      const r = await cli.query(
        `select metadata->>'documento_id' as doc, metadata->>'secao' as secao, round((1 - (embedding <=> $1::vector))::numeric, 3) as sim
           from kb_documentos order by embedding <=> $1::vector limit 3`,
        [q],
      );
      const ok = r.rows.some((l) => esperados.includes(l.doc));
      if (ok) acertos++;
      console.log(`${ok ? '✔' : '✖'} ${pergunta}\n    ${r.rows.map((l) => `${l.sim} ${l.doc} § ${l.secao}`).join('\n    ')}`);
    }
    console.log(`Acerto (documento pertinente no top 3): ${acertos}/${perguntas.length}`);
  }
} catch (e: any) {
  await cli.query('rollback').catch(() => {});
  console.error('Falha:', String(e.message).replace(/postgres(ql)?:\/\/\S+/g, 'postgres://***'));
  process.exitCode = 1;
} finally {
  await cli.end();
}
