/**
 * [S07] Avaliação de qualidade do agente.
 *
 * Gatilhos: manual, toda segunda às 07:00 e webhook protegido POST /webhook/sentinela/avaliar
 * { limite?, ids? } (responde com o resumo da rodada).
 *
 * Conjunto de referência (regras/avaliacao.ts: 10 perguntas com base, 4 sem base, 1 de métrica)
 * → agente (S04-AG, origem "avaliacao", uma execução por pergunta) → trechos dos documentos
 * citados (kb_documentos) → IA como juíza da fidelidade (Gemini Flash, modelo diferente do
 * agente) → pontuação (acerto de fonte, recusa correta, ferramenta esperada, fidelidade)
 * → tabela avaliacoes → resumo no Telegram.
 */
import { add, agendar, cadeiaIA, codigo, executarComEntradas, MODELO_FLASH, RETRY, sql, telegramMsg } from '../lib/nos.ts';
import { codigoDe } from '../lib/bundle.ts';
import { cfg, Workflow } from '../lib/wf.ts';
import { SAIDA_JUIZ, SISTEMA_JUIZ } from '../regras/avaliacao.ts';
import { CAMPOS_AGENTE } from './s04.ts';

const REGRAS = ['avaliacao.ts'];

export function s07() {
  const wf = new Workflow('S07', '[S07] Avaliação de qualidade do agente', { arquivo: 's07-avaliacao.json' });

  const manual = add(wf, 'Executar manualmente', 'manual', {});
  const semanal = add(wf, 'Toda segunda às 07:00', 'schedule', agendar('0 7 * * 1'));
  const gancho = add(
    wf,
    'Avaliar pela API',
    'webhook',
    { httpMethod: 'POST', path: 'sentinela/avaliar', authentication: 'headerAuth', responseMode: 'lastNode', responseData: 'firstEntryJson', options: {} },
    { webhook: true, credenciais: ['sentinela'] },
  );
  const conj = add(
    wf,
    'Conjunto de referência',
    'code',
    codigo(
      codigoDe(
        REGRAS,
        `const b = $input.first().json.body || {};
const ids = Array.isArray(b.ids) ? b.ids.map(String) : null;
let casos = ids ? CONJUNTO.filter((c) => ids.includes(c.id)) : CONJUNTO;
const limite = parseInt(b.limite, 10);
if (limite > 0) casos = casos.slice(0, limite);
const agora = new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).replace(' ', 'T').slice(0, 16);
const rodada = 'aval-' + agora + '-' + $execution.id;
return casos.map((c) => ({ json: { ...c, rodada } }));`,
      ),
    ),
  );
  wf.liga(manual, conj).liga(semanal, conj).liga(gancho, conj);

  const agente = add(
    wf,
    'Perguntar ao agente (avaliação)',
    'execWf',
    executarComEntradas(
      wf.depende('S04-AG'),
      CAMPOS_AGENTE,
      { modo: 'pergunta', origem: 'avaliacao', texto: '={{ $json.pergunta }}', sessao: '=aval:{{ $json.rodada }}:{{ $json.id }}' },
      true,
      'each',
    ),
  );
  const docs = add(
    wf,
    'Documentos citados',
    'code',
    codigo(codigoDe(REGRAS, `return $input.all().map((it) => ({ json: { docs_json: JSON.stringify(documentosCitados(it.json.saida?.fontes)) } }));`)),
  );
  const trechos = add(
    wf,
    'Trechos dos documentos citados',
    'postgres',
    sql(
      `select coalesce(string_agg(left(t.text, 1200), E'\\n---\\n'), '') as contexto
from (
  select text from kb_documentos
  where metadata->>'documento_id' in (select jsonb_array_elements_text($1::jsonb))
  order by metadata->>'documento_id', (metadata->>'ordem')::int
  limit 12
) t;`,
      '={{ [ $json.docs_json ] }}',
    ),
    { credenciais: ['supabase'], retry: RETRY },
  );
  const montar = add(
    wf,
    'Montar julgamento',
    'code',
    codigo(
      codigoDe(
        REGRAS,
        `const casos = $('Conjunto de referência').all().map((i) => i.json);
const resp = $('Perguntar ao agente (avaliação)').all().map((i) => i.json);
const ctx = $input.all().map((i) => i.json.contexto || '');
return casos.map((c, i) => ({ json: { caso: c, agente: resp[i] || {}, prompt_juiz: promptJuiz(c, resp[i]?.saida, ctx[i]) } }));`,
      ),
    ),
  );
  wf.sequencia(conj, agente, docs, trechos, montar);

  const juiz = cadeiaIA(wf, 'Juiz de fidelidade', {
    prompt: '={{ $json.prompt_juiz }}',
    sistema: SISTEMA_JUIZ,
    exemploSaida: SAIDA_JUIZ,
    modelo: MODELO_FLASH,
    reserva: 'gemini',
    temperatura: 0,
    maxTokens: 512,
    erroNaSaida: false,
  });
  wf.liga(montar, juiz);

  const pontuarNo = add(
    wf,
    'Pontuar',
    'code',
    codigo(
      codigoDe(
        REGRAS,
        `const base = $('Montar julgamento').all().map((i) => i.json);
const notas = $input.all().map((i) => i.json.output || {});
return base.map((b, i) => {
  const c = b.caso, a = b.agente || {}, s = a.saida || {};
  const p = pontuar(c, s, a.ferramentas || [], notas[i]);
  return { json: { registro: {
    rodada: c.rodada, pergunta_id: c.id, tipo: c.tipo, pergunta: c.pergunta, esperado: c.esperado,
    resposta: s.resposta || null, fontes: s.fontes || [], ferramentas: a.ferramentas || [],
    ...p, justificativa: notas[i].justificativa ? String(notas[i].justificativa).slice(0, 400) : null,
    interacao_id: a.interacao_id || null, duracao_ms: a.duracao_ms ?? null,
  } } };
});`,
      ),
    ),
  );
  const gravar = add(
    wf,
    'Registrar avaliação',
    'postgres',
    sql(
      `insert into avaliacoes (rodada, pergunta_id, tipo, pergunta, esperado, resposta, fontes, ferramentas, acerto_fonte, recusa_correta,
  usou_ferramenta_esperada, fidelidade, justificativa, interacao_id, duracao_ms)
select r.rodada, r.pergunta_id, r.tipo, r.pergunta, coalesce(r.esperado, '[]'), r.resposta, coalesce(r.fontes, '[]'), coalesce(r.ferramentas, '[]'),
  r.acerto_fonte, r.recusa_correta, r.usou_ferramenta_esperada, r.fidelidade, r.justificativa,
  (select id from agente_interacoes where id::text = r.interacao_id), r.duracao_ms
from jsonb_to_record($1::jsonb) as r(rodada text, pergunta_id text, tipo text, pergunta text, esperado jsonb, resposta text, fontes jsonb,
  ferramentas jsonb, acerto_fonte boolean, recusa_correta boolean, usou_ferramenta_esperada boolean, fidelidade numeric, justificativa text,
  interacao_id text, duracao_ms int)
returning id;`,
      '={{ [ JSON.stringify($json.registro) ] }}',
    ),
    { credenciais: ['supabase'], retry: RETRY },
  );
  const resumo = add(
    wf,
    'Resumo da avaliação',
    'code',
    codigo(
      codigoDe(
        REGRAS,
        `const linhas = $('Pontuar').all().map((i) => i.json.registro);
const r = resumirRodada(linhas);
const falhas = linhas.filter((l) => l.acerto_fonte === false || !l.recusa_correta || l.usou_ferramenta_esperada === false || (l.fidelidade !== null && l.fidelidade < 0.6)).map((l) => l.pergunta_id);
const rodada = linhas[0]?.rodada ?? '-';
return [{ json: { rodada, ...r, falhas, detalhes: linhas.map((l) => ({ id: l.pergunta_id, tipo: l.tipo, acerto_fonte: l.acerto_fonte, recusa_correta: l.recusa_correta,
  usou_ferramenta_esperada: l.usou_ferramenta_esperada, fidelidade: l.fidelidade, fontes: (l.fontes || []).map((f) => f.id), justificativa: l.justificativa })),
  texto: textoAvaliacao(rodada, r, falhas) } }];`,
      ),
    ),
  );
  const tg = add(wf, 'Enviar resultado da avaliação', 'telegram', telegramMsg(cfg('TELEGRAM_CHAT_ID'), '={{ $json.texto }}'), {
    credenciais: ['telegram'],
    retry: { tentativas: 2, esperaMs: 2000 },
    emErro: 'continuar',
  });
  const fim = add(wf, 'Resultado da rodada', 'code', codigo(`const r = $('Resumo da avaliação').first().json;\nconst { texto, ...resto } = r;\nreturn [{ json: resto }];`));
  wf.liga(juiz, pontuarNo);
  wf.sequencia(pontuarNo, gravar, resumo, tg, fim);
  return wf.json();
}
