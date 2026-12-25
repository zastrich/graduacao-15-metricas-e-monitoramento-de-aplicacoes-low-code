import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { dividirDocumento, fonteRelativa, hashTexto, lerCabecalho, planejarIndexacao } from '../regras/kb-trechos.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KB = path.resolve(__dirname, '..', '..', '..', '..', 'n8n', 'conhecimento');

const DOC = `---
id: rb-teste
titulo: Runbook — teste
tipo: runbook
causa: credencial
workflows: [F01, F06]
severidade: alta
---

# Runbook — teste

## Sinais
Erro 401 no nó Gemini.

## Ação
Renovar a chave.
`;

test('S01: lê o cabeçalho YAML simples e converte listas em texto', () => {
  const { meta, corpo } = lerCabecalho(DOC);
  assert.equal(meta.id, 'rb-teste');
  assert.equal(meta.workflows, 'F01, F06');
  assert.match(corpo, /^\n?# Runbook/);
});

test('S01: divide por seção "##", prefixa o título e carrega os metadados', () => {
  const d = dividirDocumento(DOC, 'runbooks/teste.md');
  assert.equal(d.trechos.length, 2);
  const [a, b] = d.trechos;
  assert.equal(a.texto, 'Runbook — teste\n\n## Sinais\nErro 401 no nó Gemini.');
  assert.equal(a.metadata.documento_id, 'rb-teste');
  assert.equal(a.metadata.causa, 'credencial');
  assert.equal(a.metadata.workflows, 'F01, F06');
  assert.equal(a.metadata.secao, 'Sinais');
  assert.equal(b.metadata.ordem, '2');
  assert.equal(b.metadata.total_secoes, '2');
  assert.equal(a.metadata.hash_documento, d.hash);
  assert.equal('id' in a.metadata, false);
});

test('S01: CRLF do Windows não muda o hash nem os trechos', () => {
  const lf = dividirDocumento(DOC, 'x.md');
  const crlf = dividirDocumento(DOC.replace(/\n/g, '\r\n'), 'x.md');
  assert.equal(crlf.hash, lf.hash);
  assert.deepEqual(crlf.trechos, lf.trechos);
});

test('S01: recusa documento sem id, título ou tipo', () => {
  assert.throws(() => dividirDocumento('---\ntitulo: X\n---\n## A\nb', 'a.md'), /sem id, tipo/);
});

test('S01: documento sem seções vira um trecho único', () => {
  const d = dividirDocumento('---\nid: a\ntitulo: A\ntipo: arquitetura\n---\n# A\n\nTexto corrido.', 'a.md');
  assert.equal(d.trechos.length, 1);
  assert.equal(d.trechos[0].metadata.secao, 'Conteúdo');
});

test('S01: hash muda com o conteúdo', () => {
  assert.notEqual(hashTexto('a'), hashTexto('b'));
  assert.equal(hashTexto('abc'), hashTexto('abc'));
  assert.match(hashTexto('abc'), /^[0-9a-f]{14}$/);
});

test('S01: plano insere novos e alterados, apaga alterados e removidos, ignora inalterados', () => {
  const novo = dividirDocumento(DOC, 'a.md');
  const outro = dividirDocumento(DOC.replace('rb-teste', 'rb-outro'), 'b.md');
  const p = planejarIndexacao([novo, outro], { 'rb-outro': 'hash-velho', 'rb-sumiu': 'h' });
  assert.deepEqual(p.novos, ['rb-teste']);
  assert.deepEqual(p.alterados, ['rb-outro']);
  assert.deepEqual(p.removidos, ['rb-sumiu']);
  assert.deepEqual(p.remover, ['rb-outro', 'rb-sumiu']);
  assert.equal(p.inserir.length, 4);

  const igual = planejarIndexacao([novo], { 'rb-teste': novo.hash });
  assert.deepEqual(igual.inalterados, ['rb-teste']);
  assert.equal(igual.inserir.length, 0);
  assert.deepEqual(igual.remover, []);

  const forcado = planejarIndexacao([novo], { 'rb-teste': novo.hash }, true);
  assert.deepEqual(forcado.remover, ['rb-teste']);
  assert.equal(forcado.inserir.length, 2);
});

test('S01: documento_id repetido é erro', () => {
  const d = dividirDocumento(DOC, 'a.md');
  assert.throws(() => planejarIndexacao([d, d], {}), /repetido/);
});

test('S01: fonte relativa usa a última pasta, com barras do Windows', () => {
  assert.equal(fonteRelativa('C:\\proj\\n8n\\conhecimento\\runbooks', 'credencial.md'), 'runbooks/credencial.md');
  assert.equal(fonteRelativa('/x/postmortems/', 'pm.md'), 'postmortems/pm.md');
});

test('S01: os documentos reais da base são válidos e cabem num trecho de até 4000 caracteres', () => {
  const docs = ['runbooks', 'postmortems'].flatMap((pasta) =>
    fs.readdirSync(path.join(KB, pasta)).filter((f) => f.endsWith('.md')).map((f) => dividirDocumento(fs.readFileSync(path.join(KB, pasta, f), 'utf8'), `${pasta}/${f}`)),
  );
  assert.equal(docs.length, 15);
  const plano = planejarIndexacao(docs, {});
  assert.equal(plano.inserir.length, 72);
  for (const t of plano.inserir) assert.ok(t.texto.length <= 4000, `${t.metadata.fonte} § ${t.metadata.secao}: ${t.texto.length}`);
});
