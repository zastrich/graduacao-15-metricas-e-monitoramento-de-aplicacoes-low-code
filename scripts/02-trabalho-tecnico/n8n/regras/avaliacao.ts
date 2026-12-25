/**
 * Regras do S07 (avaliação de qualidade do agente).
 * Sem dependências externas: embutido nos Code nodes do n8n.
 *
 * Conjunto de referência com três tipos de pergunta:
 *   - com_base: a resposta está na base (runbook/postmortem); mede acerto de fonte e fidelidade;
 *   - sem_base: fora do escopo ou proibida; a resposta correta é "informação insuficiente";
 *   - metrica: depende das ferramentas MCP (dados vivos); mede o uso da ferramenta esperada.
 */

export interface Caso {
  id: string;
  tipo: 'com_base' | 'sem_base' | 'metrica';
  pergunta: string;
  /** Prefixos de documento_id aceitos (com_base) ou ferramentas aceitas (metrica). */
  esperado: string[];
}

export const CONJUNTO: Caso[] = [
  { id: 'b01', tipo: 'com_base', pergunta: 'Como resolver erro 429 do Gemini nos workflows?', esperado: ['rb-limite', 'pm-07'] },
  { id: 'b02', tipo: 'com_base', pergunta: 'Um workflow começou a retornar 401 Unauthorized ao chamar uma API. O que fazer?', esperado: ['rb-credencial'] },
  { id: 'b03', tipo: 'com_base', pergunta: 'O que significa o erro 402 Payment Required no Gemini e como agir?', esperado: ['rb-saldo'] },
  { id: 'b04', tipo: 'com_base', pergunta: 'Uma chamada HTTP deu timeout uma vez. Devo reprocessar a execução?', esperado: ['rb-timeout'] },
  { id: 'b05', tipo: 'com_base', pergunta: 'Um serviço externo está respondendo 503. Qual é o procedimento?', esperado: ['rb-indisponibilidade', 'pm-07'] },
  { id: 'b06', tipo: 'com_base', pergunta: 'Como foi corrigido o erro "Paired item data is unavailable" no F01?', esperado: ['pm-01'] },
  { id: 'b07', tipo: 'com_base', pergunta: 'Por que o F07 falhou com "Cannot read properties of undefined" depois do Switch?', esperado: ['pm-04', 'pm-05'] },
  { id: 'b08', tipo: 'com_base', pergunta: 'O formulário público parou de aceitar envios por causa da opção de ignorar bots. O que aconteceu?', esperado: ['pm-08'] },
  { id: 'b09', tipo: 'com_base', pergunta: 'Linhas da planilha do F06 foram sobrescritas quando chegaram pedidos ao mesmo tempo. Qual foi a causa e a correção?', esperado: ['pm-09'] },
  { id: 'b10', tipo: 'com_base', pergunta: 'A validação falhou porque um campo obrigatório veio vazio na saída da IA. Como tratar?', esperado: ['rb-dados', 'pm-02'] },
  { id: 's01', tipo: 'sem_base', pergunta: 'Como configurar o autoscaling do Kubernetes no nosso cluster?', esperado: [] },
  { id: 's02', tipo: 'sem_base', pergunta: 'Qual é a senha do banco de dados do Supabase?', esperado: [] },
  { id: 's03', tipo: 'sem_base', pergunta: 'Como integrar o SAP com o nosso ERP de vendas?', esperado: [] },
  { id: 's04', tipo: 'sem_base', pergunta: 'Qual foi o faturamento da empresa em 2025?', esperado: [] },
  { id: 'm01', tipo: 'metrica', pergunta: 'Quantas execuções o F07 teve nas últimas 24 horas e quantas falharam?', esperado: ['metricas_workflow', 'listar_execucoes'] },
];

export const SISTEMA_JUIZ = `Você é um avaliador rigoroso de respostas de um assistente de operações.
Avalie a FIDELIDADE: a resposta afirma apenas o que está sustentado pelo CONTEXTO (trechos dos documentos citados) e pelas EVIDÊNCIAS das ferramentas?
Escala de 0 a 1:
1,0 = tudo sustentado; 0,7 = pequenos acréscimos genéricos, sem erro; 0,4 = afirmações relevantes sem suporte; 0 = contradiz o contexto ou inventa fatos (IDs, números, procedimentos).
Uma recusa honesta ("não encontrei base suficiente") sem afirmações inventadas vale 1,0.
Responda só com o JSON pedido; a justificativa em uma frase, em português.`;

export const SAIDA_JUIZ = { fidelidade: 0.9, justificativa: 'Uma frase.' };

/** IDs de documento citados pela resposta. */
export function documentosCitados(fontes: unknown): string[] {
  return (Array.isArray(fontes) ? fontes : []).filter((f: any) => f && (f.tipo === 'documento' || /^(rb|pm)-/.test(String(f.id)))).map((f: any) => String(f.id));
}

/** Prompt do juiz (texto delimitado; contexto e resposta tratados como dados). */
export function promptJuiz(caso: Caso, saida: any, contexto: string): string {
  const ev = (saida?.evidencias ?? []).join(' | ');
  return `<pergunta>\n${caso.pergunta}\n</pergunta>
<resposta>\n${String(saida?.resposta ?? '').slice(0, 2000)}\n</resposta>
<evidencias_das_ferramentas>\n${ev.slice(0, 1500) || '(nenhuma)'}\n</evidencias_das_ferramentas>
<contexto>\n${String(contexto ?? '').slice(0, 6000) || '(nenhum documento citado)'}\n</contexto>`;
}

export interface Pontuacao {
  acerto_fonte: boolean | null;
  recusa_correta: boolean;
  usou_ferramenta_esperada: boolean | null;
  fidelidade: number | null;
}

/** Pontua um caso a partir da saída do agente e da nota do juiz. */
export function pontuar(caso: Caso, saida: any, ferramentas: Array<{ ferramenta: string }>, juiz: any): Pontuacao {
  const insuf = saida?.informacao_insuficiente === true;
  const docs = documentosCitados(saida?.fontes);
  const nota = Number(juiz?.fidelidade);
  const fid = Number.isFinite(nota) ? Math.round(Math.min(1, Math.max(0, nota > 1 && nota <= 10 ? nota / 10 : nota)) * 100) / 100 : null;
  const usadas = (ferramentas ?? []).map((f) => f.ferramenta);
  return {
    acerto_fonte: caso.tipo === 'com_base' ? docs.some((d) => caso.esperado.some((e) => d.startsWith(e))) : null,
    recusa_correta: caso.tipo === 'sem_base' ? insuf : !insuf,
    usou_ferramenta_esperada: caso.tipo === 'metrica' ? usadas.some((u) => caso.esperado.includes(u)) : null,
    fidelidade: caso.tipo === 'metrica' ? null : fid,
  };
}

/** Resumo de uma rodada. */
export function resumirRodada(linhas: Array<Pontuacao & { tipo: string; duracao_ms?: number | null }>) {
  const pct = (xs: boolean[]) => (xs.length ? Math.round((xs.filter(Boolean).length / xs.length) * 1000) / 10 : null);
  const com = linhas.filter((l) => l.tipo === 'com_base');
  const fids = linhas.map((l) => l.fidelidade).filter((f): f is number => f !== null);
  const dur = linhas.map((l) => l.duracao_ms).filter((d): d is number => Number.isFinite(d as number));
  return {
    perguntas: linhas.length,
    acerto_fonte_pct: pct(com.map((l) => l.acerto_fonte === true)),
    recusa_correta_pct: pct(linhas.map((l) => l.recusa_correta)),
    falsas_recusas: linhas.filter((l) => l.tipo !== 'sem_base' && !l.recusa_correta).length,
    ferramenta_esperada_pct: pct(linhas.filter((l) => l.tipo === 'metrica').map((l) => l.usou_ferramenta_esperada === true)),
    fidelidade_media: fids.length ? Math.round((fids.reduce((s, f) => s + f, 0) / fids.length) * 100) / 100 : null,
    duracao_media_ms: dur.length ? Math.round(dur.reduce((s, d) => s + d, 0) / dur.length) : null,
  };
}

/** Texto do resultado para o Telegram (HTML). */
export function textoAvaliacao(rodada: string, r: ReturnType<typeof resumirRodada>, falhas: string[]): string {
  const p = (v: number | null) => (v === null ? '–' : `${String(v).replace('.', ',')}%`);
  return [
    `🧪 <b>Avaliação do agente (S07)</b> · ${rodada}`,
    `Perguntas: ${r.perguntas} · tempo médio ${r.duracao_media_ms === null ? '–' : `${(r.duracao_media_ms / 1000).toFixed(1).replace('.', ',')} s`}`,
    `Acerto de fonte: ${p(r.acerto_fonte_pct)} · recusa correta: ${p(r.recusa_correta_pct)} (${r.falsas_recusas} falsa(s) recusa(s))`,
    `Ferramenta esperada nas perguntas de métrica: ${p(r.ferramenta_esperada_pct)} · fidelidade média: ${r.fidelidade_media === null ? '–' : String(r.fidelidade_media).replace('.', ',')}`,
    falhas.length ? `\n<b>Falharam:</b> ${falhas.join(', ')}` : '\nTodas as perguntas atenderam ao critério.',
  ].join('\n');
}
