// [S01] Indexar base de conhecimento › Planejar indexação
// ---- regras/kb-trechos.ts (gerado de TypeScript; não editar aqui) ----
const CAMPOS_OBRIGATORIOS = ['id', 'titulo', 'tipo'];
function hashTexto(texto) {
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
function lerCabecalho(texto) {
    const t = texto.replace(/^﻿/, '').replace(/\r\n/g, '\n');
    const m = t.match(/^---\n([\s\S]*?)\n---\n?/);
    if (!m)
        return { meta: {}, corpo: t };
    const meta = {};
    for (const linha of m[1].split('\n')) {
        const kv = linha.match(/^([A-Za-z_][\w-]*):\s*(.*?)\s*(#.*)?$/);
        if (!kv)
            continue;
        let valor = kv[2];
        const lista = valor.match(/^\[(.*)\]$/);
        if (lista)
            valor = lista[1].split(',').map((x) => x.trim()).filter(Boolean).join(', ');
        meta[kv[1]] = valor.replace(/^["']|["']$/g, '');
    }
    return { meta, corpo: t.slice(m[0].length) };
}
function dividirDocumento(texto, fonte) {
    const { meta, corpo } = lerCabecalho(texto);
    const faltando = CAMPOS_OBRIGATORIOS.filter((c) => !meta[c]);
    if (faltando.length)
        throw new Error(`${fonte}: cabeçalho sem ${faltando.join(', ')}`);
    const hash = hashTexto(texto.replace(/\r\n/g, '\n'));
    const partes = corpo.split(/^## +/m);
    const secoes = [];
    for (const parte of partes.slice(1)) {
        const quebra = parte.indexOf('\n');
        const titulo = (quebra < 0 ? parte : parte.slice(0, quebra)).trim();
        const conteudo = (quebra < 0 ? '' : parte.slice(quebra + 1)).trim();
        if (conteudo)
            secoes.push({ titulo, conteudo });
    }
    if (!secoes.length) {
        const conteudo = corpo.replace(/^# .*\n?/m, '').trim();
        if (conteudo)
            secoes.push({ titulo: 'Conteúdo', conteudo });
    }
    const base = {};
    for (const [k, v] of Object.entries(meta))
        if (k !== 'id' && v !== '')
            base[k] = v;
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
function planejarIndexacao(docs, indexados, forcar = false) {
    const vistos = new Set();
    const plano = { inserir: [], remover: [], novos: [], alterados: [], removidos: [], inalterados: [] };
    for (const d of docs) {
        if (vistos.has(d.documento_id))
            throw new Error(`documento_id repetido: ${d.documento_id} (${d.fonte})`);
        vistos.add(d.documento_id);
        const anterior = indexados[d.documento_id];
        if (anterior === undefined)
            plano.novos.push(d.documento_id);
        else if (anterior !== d.hash || forcar)
            plano.alterados.push(d.documento_id);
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
function fonteRelativa(diretorio, arquivo) {
    const d = String(diretorio ?? '').replace(/\\/g, '/');
    const pasta = d.split('/').filter(Boolean).pop() ?? '';
    return pasta ? `${pasta}/${arquivo}` : arquivo;
}

// ---- entrada ----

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
} }];
