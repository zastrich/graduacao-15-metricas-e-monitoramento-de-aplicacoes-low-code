/**
 * [S01] Indexar base de conhecimento (RAG).
 *
 * Gatilhos: manual, webhook protegido (POST /webhook/sentinela/indexar, Bearer SENTINELA_TOKEN,
 * corpo opcional {"forcar": true}) e todo dia às 06:00.
 *
 * Lê os Markdown de n8n/conhecimento (runbooks e postmortems) → divide por seção (regras/kb-trechos.ts)
 * → compara com o que já está em kb_documentos (hash por documento) → apaga versões antigas
 * → gera embeddings Gemini e grava no pgvector só o que é novo ou mudou → log (SUB-LOG).
 * Rodar de novo sem mudanças não gasta embeddings.
 */
import { logar } from '../lib/comum.ts';
import { add, agendar, codigo, MODELO_EMBEDDING, RETRY, RETRY_IA, seVerdadeiro, sql, TABELA_KB } from '../lib/nos.ts';
import { codigoDe } from '../lib/bundle.ts';
import { cfg, Workflow } from '../lib/wf.ts';

/** Campos de metadata gravados em cada trecho (todos texto). */
export const CAMPOS_METADATA = [
  'documento_id',
  'titulo',
  'tipo',
  'causa',
  'workflows',
  'severidade',
  'secao',
  'ordem',
  'total_secoes',
  'fonte',
  'hash_documento',
  'atualizado_em',
  'defeito',
  'incidente_id',
  'corrigido_em',
] as const;

export function s01() {
  const wf = new Workflow('S01', '[S01] Indexar base de conhecimento', { arquivo: 's01-indexar-conhecimento.json' });

  const manual = add(wf, 'Executar manualmente', 'manual', {});
  const gancho = add(
    wf,
    'Webhook: indexar',
    'webhook',
    { httpMethod: 'POST', path: 'sentinela/indexar', authentication: 'headerAuth', responseMode: 'lastNode', responseData: 'firstEntryJson', options: {} },
    { webhook: true, credenciais: ['sentinela'] },
  );
  const diario = add(wf, 'Todo dia às 06:00', 'schedule', agendar('0 6 * * *'));

  const ler = add(
    wf,
    'Ler arquivos da base',
    'lerArquivo',
    { operation: 'read', fileSelector: `${cfg('KB_DIR')}/{runbooks,postmortems}/*.md`, options: {} },
    { executarUmaVez: true },
  );
  const extrair = add(wf, 'Extrair texto', 'extrairArquivo', { operation: 'text', destinationKey: 'conteudo', options: {} });

  const dividir = add(
    wf,
    'Dividir em trechos',
    'code',
    codigo(
      codigoDe(
        ['kb-trechos.ts'],
        `
const arquivos = $('Ler arquivos da base').all();
const docs = $input.all().map((item, i) => {
  const bin = (arquivos[i] && arquivos[i].binary && arquivos[i].binary.data) || {};
  return dividirDocumento(String(item.json.conteudo || ''), fonteRelativa(bin.directory || '', bin.fileName || ('arquivo-' + i)));
});
const corpo = $('Webhook: indexar').isExecuted ? ($('Webhook: indexar').first().json.body || {}) : {};
return [{ json: {
  docs,
  forcar: corpo.forcar === true,
  total_documentos: docs.length,
  total_trechos: docs.reduce((s, d) => s + d.trechos.length, 0),
} }];`,
      ),
    ),
  );

  const indexados = add(
    wf,
    'Documentos já indexados',
    'postgres',
    sql(`select metadata->>'documento_id' as documento_id, max(metadata->>'hash_documento') as hash, count(*)::int as trechos
from ${TABELA_KB} group by 1 order by 1;`),
    { credenciais: ['supabase'], retry: RETRY, sempreSaida: true, executarUmaVez: true },
  );

  const planejar = add(
    wf,
    'Planejar indexação',
    'code',
    codigo(
      codigoDe(
        ['kb-trechos.ts'],
        `
const d = $('Dividir em trechos').first().json;
const indexados = {};
for (const { json } of $input.all()) if (json.documento_id) indexados[json.documento_id] = String(json.hash || '');
const p = planejarIndexacao(d.docs, indexados, d.forcar);
return [{ json: {
  inserir: p.inserir,
  remover: p.remover,
  resumo: {
    documentos: d.total_documentos,
    trechos_no_disco: d.total_trechos,
    novos: p.novos,
    alterados: p.alterados,
    removidos: p.removidos,
    inalterados: p.inalterados.length,
    trechos_a_inserir: p.inserir.length,
    forcado: d.forcar,
  },
} }];`,
      ),
    ),
  );

  const apagar = add(
    wf,
    'Apagar versões antigas',
    'postgres',
    sql(
      `with apagados as (
  delete from ${TABELA_KB}
  where metadata->>'documento_id' in (select jsonb_array_elements_text($1::jsonb))
  returning 1
)
select count(*)::int as trechos_apagados from apagados;`,
      `={{ [ JSON.stringify($json.remover) ] }}`,
    ),
    { credenciais: ['supabase'], retry: RETRY, executarUmaVez: true },
  );

  const ha = add(wf, 'Há trechos a inserir?', 'if', seVerdadeiro(`={{ $('Planejar indexação').first().json.inserir.length > 0 }}`, 's01:ha'));
  const separar = add(wf, 'Um item por trecho', 'code', codigo(`return $('Planejar indexação').first().json.inserir.map((t) => ({ json: t }));`));

  const gravar = add(
    wf,
    'Gravar no pgvector',
    'pgvector',
    { mode: 'insert', tableName: TABELA_KB, embeddingBatchSize: 50, options: {} },
    { credenciais: ['supabase'], retry: RETRY_IA },
  );
  const emb = add(wf, 'Embeddings Gemini', 'embeddingsGemini', { modelName: MODELO_EMBEDDING }, { credenciais: ['gemini'] });
  const carregador = add(wf, 'Trecho como documento', 'carregadorDocs', {
    dataType: 'json',
    jsonMode: 'expressionData',
    jsonData: '={{ $json.texto }}',
    textSplittingMode: 'custom',
    options: {
      metadata: {
        metadataValues: CAMPOS_METADATA.map((c) => ({ name: c, value: `={{ $json.metadata.${c} ?? '' }}` })),
      },
    },
  });
  // Seções já são o trecho: o divisor só atua se alguma passar de 4000 caracteres.
  const divisor = add(wf, 'Divisor (só seções longas)', 'divisorTexto', { chunkSize: 4000, chunkOverlap: 200, options: { splitCode: 'markdown' } });
  wf.sub(emb, gravar, 'ai_embedding');
  wf.sub(carregador, gravar, 'ai_document');
  wf.sub(divisor, carregador, 'ai_textSplitter');

  const resumo = add(
    wf,
    'Resumo',
    'code',
    codigo(`const r = $('Planejar indexação').first().json.resumo;
const apagados = $('Apagar versões antigas').first().json.trechos_apagados || 0;
const gravados = $('Gravar no pgvector').isExecuted ? $('Gravar no pgvector').all().length : 0;
return [{ json: { ...r, trechos_apagados: apagados, trechos_gravados: gravados } }];`),
    { executarUmaVez: true },
  );
  const [log] = logar(wf, 'indexação', { etapa: 'indexacao', status: 'ok', resumo: '={{ $json }}' });

  wf.liga(manual, ler).liga(gancho, ler).liga(diario, ler);
  wf.sequencia(ler, extrair, dividir, indexados, planejar, apagar, ha);
  wf.liga(ha, separar, 0).liga(ha, resumo, 1);
  wf.sequencia(separar, gravar, resumo, log);
  return wf.json();
}
