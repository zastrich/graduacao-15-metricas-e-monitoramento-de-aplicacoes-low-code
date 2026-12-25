/**
 * Regras do S01 (indexação da base de conhecimento).
 * Sem dependências: o arquivo é transpilado e embutido no Code node.
 *
 * Cada documento de n8n/conhecimento é Markdown com cabeçalho YAML simples
 * (chave: valor, listas em [a, b]). O corpo é dividido nas seções "## ",
 * e cada seção vira um trecho prefixado pelo título do documento.
 */

export interface Trecho {
  texto: string;
  metadata: Record<string, string>;
}

export interface Documento {
  documento_id: string;
  hash: string;
  fonte: string;
  trechos: Trecho[];
}

export interface PlanoIndexacao {
  inserir: Trecho[];
  /** documento_id cujos trechos antigos devem ser apagados (alterados ou removidos do disco). */
  remover: string[];
  novos: string[];
  alterados: string[];
  removidos: string[];
  inalterados: string[];
}

const CAMPOS_OBRIGATORIOS = ['id', 'titulo', 'tipo'];

/** Hash não criptográfico (cyrb53) em hexadecimal: só detecta mudança de conteúdo. */
export function hashTexto(texto: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/** Separa o cabeçalho YAML simples do corpo. Valores de lista viram texto "a, b". */
export function lerCabecalho(texto: string): { meta: Record<string, string>; corpo: string } {
  const t = texto.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const m = t.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { meta: {}, corpo: t };
  const meta: Record<string, string> = {};
  for (const linha of m[1].split('\n')) {
    const kv = linha.match(/^([A-Za-z_][\w-]*):\s*(.*?)\s*(#.*)?$/);
    if (!kv) continue;
    let valor = kv[2];
    const lista = valor.match(/^\[(.*)\]$/);
    if (lista) valor = lista[1].split(',').map((x) => x.trim()).filter(Boolean).join(', ');
    meta[kv[1]] = valor.replace(/^["']|["']$/g, '');
  }
  return { meta, corpo: t.slice(m[0].length) };
}

/** Divide um documento em trechos (um por seção "## "). */
export function dividirDocumento(texto: string, fonte: string): Documento {
  const { meta, corpo } = lerCabecalho(texto);
  const faltando = CAMPOS_OBRIGATORIOS.filter((c) => !meta[c]);
  if (faltando.length) throw new Error(`${fonte}: cabeçalho sem ${faltando.join(', ')}`);
  const hash = hashTexto(texto.replace(/\r\n/g, '\n'));

  const partes = corpo.split(/^## +/m);
  const secoes: Array<{ titulo: string; conteudo: string }> = [];
  for (const parte of partes.slice(1)) {
    const quebra = parte.indexOf('\n');
    const titulo = (quebra < 0 ? parte : parte.slice(0, quebra)).trim();
    const conteudo = (quebra < 0 ? '' : parte.slice(quebra + 1)).trim();
    if (conteudo) secoes.push({ titulo, conteudo });
  }
  if (!secoes.length) {
    const conteudo = corpo.replace(/^# .*\n?/m, '').trim();
    if (conteudo) secoes.push({ titulo: 'Conteúdo', conteudo });
  }

  const base: Record<string, string> = {};
  for (const [k, v] of Object.entries(meta)) if (k !== 'id' && v !== '') base[k] = v;
  const trechos = secoes.map((s, i) => ({
    texto: `${meta.titulo}\n\n## ${s.titulo}\n${s.conteudo}`,
    metadata: {
      ...base,
      documento_id: meta.id,
      fonte,
      secao: s.titulo,
      ordem: String(i + 1),
      total_secoes: String(secoes.length),
      hash_documento: hash,
    },
  }));
  return { documento_id: meta.id, hash, fonte, trechos };
}

/**
 * Compara os documentos do disco com os já indexados (documento_id → hash)
 * e decide o que inserir e o que apagar. Documento alterado é reindexado por inteiro.
 */
export function planejarIndexacao(docs: Documento[], indexados: Record<string, string>, forcar = false): PlanoIndexacao {
  const vistos = new Set<string>();
  const plano: PlanoIndexacao = { inserir: [], remover: [], novos: [], alterados: [], removidos: [], inalterados: [] };
  for (const d of docs) {
    if (vistos.has(d.documento_id)) throw new Error(`documento_id repetido: ${d.documento_id} (${d.fonte})`);
    vistos.add(d.documento_id);
    const anterior = indexados[d.documento_id];
    if (anterior === undefined) plano.novos.push(d.documento_id);
    else if (anterior !== d.hash || forcar) plano.alterados.push(d.documento_id);
    else {
      plano.inalterados.push(d.documento_id);
      continue;
    }
    plano.inserir.push(...d.trechos);
  }
  plano.removidos = Object.keys(indexados).filter((id) => !vistos.has(id));
  plano.remover = [...plano.alterados, ...plano.removidos];
  return plano;
}

/** Caminho relativo à pasta da base (ex.: "runbooks/credencial.md"). */
export function fonteRelativa(diretorio: string, arquivo: string): string {
  const d = String(diretorio ?? '').replace(/\\/g, '/');
  const pasta = d.split('/').filter(Boolean).pop() ?? '';
  return pasta ? `${pasta}/${arquivo}` : arquivo;
}
