-- Base de conhecimento vetorial do Sentinela (RAG).
-- Aplicar com: npm run n8n:sql   (idempotente)
--
-- Usada pelo nó "Postgres PGVector Store" do n8n (S01 grava, S03/S04 consultam),
-- com os nomes de coluna padrão do nó: id, text, metadata, embedding.
-- Embeddings: gemini-embedding-001 com dimensão padrão (3072). O nó
-- "Embeddings Google Gemini" v1 não permite reduzir a dimensão.
--
-- Sem índice ANN: HNSW/IVFFlat aceitam no máximo 2000 dimensões para o tipo
-- vector. A base tem poucas centenas de trechos, então a busca exata
-- (varredura sequencial com distância de cosseno) é rápida e mais precisa.

-- No Supabase as extensões ficam no schema "extensions", que já está no
-- search_path do usuário postgres.
create extension if not exists vector with schema extensions;

create table if not exists kb_documentos (
  id uuid primary key default gen_random_uuid(),
  text text not null,
  metadata jsonb not null default '{}'::jsonb,
  embedding vector(3072) not null
);

-- Filtros por metadados (tipo de documento, workflow, origem do arquivo).
create index if not exists kb_documentos_metadata_idx on kb_documentos using gin (metadata);

comment on table kb_documentos is
  'Trechos de runbooks, postmortems e documentação dos workflows monitorados, com embedding Gemini (3072 dims).';

-- Mesmo padrão do 001: RLS ligado e sem políticas públicas.
alter table kb_documentos enable row level security;
