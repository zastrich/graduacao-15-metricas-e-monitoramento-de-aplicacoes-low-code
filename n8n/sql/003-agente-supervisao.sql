-- Tabelas do agente (S03/S04) e da supervisão humana (S02 cria pedidos, S05 decide e executa).
-- Aplicar com: npm run n8n:sql   (idempotente)
-- Mesmo padrão do 001: RLS ligado e sem políticas públicas.

-- Pedidos de ação feitos pelo agente pelas ferramentas MCP solicitar_reprocessamento e
-- solicitar_desativacao. Nada é executado aqui: o S05 pede aprovação no Telegram.
create table if not exists acoes_aprovacao (
  id bigserial primary key,
  acao text not null check (acao in ('reprocessar_execucao', 'desativar_workflow')),
  alvo_workflow_id text not null,
  alvo_workflow text not null,
  alvo_execucao_id text,
  motivo text not null,
  solicitante text not null default 'agente',
  incidente_id bigint references incidentes (id) on delete set null,
  status text not null default 'pendente'
    check (status in ('pendente', 'aprovada', 'recusada', 'expirada', 'executada', 'falhou')),
  aprovador text,
  resultado text,
  criado_em timestamptz not null default now(),
  decidido_em timestamptz,
  executado_em timestamptz
);
create index if not exists acoes_aprovacao_status_idx on acoes_aprovacao (status, criado_em desc);
-- No máximo um pedido em aberto por ação e alvo (o agente não repete o mesmo pedido).
create unique index if not exists acoes_aprovacao_pendente_unq
  on acoes_aprovacao (acao, alvo_workflow_id, coalesce(alvo_execucao_id, ''))
  where status = 'pendente';

-- Cada resposta do agente (bot no Telegram ou diagnóstico proativo), para os indicadores.
create table if not exists agente_interacoes (
  id bigserial primary key,
  origem text not null check (origem in ('telegram', 'proativo', 'avaliacao')),
  execution_id text,
  chat_id text,
  pergunta text not null,
  resposta text,
  fontes jsonb not null default '[]'::jsonb,
  ferramentas jsonb not null default '[]'::jsonb,
  tokens_entrada integer,
  tokens_saida integer,
  duracao_ms integer,
  confianca text,
  informacao_insuficiente boolean not null default false,
  modelo text,
  usou_reserva boolean not null default false,
  erro text,
  feedback smallint check (feedback in (-1, 1)),
  incidente_id bigint references incidentes (id) on delete set null,
  criado_em timestamptz not null default now()
);
create index if not exists agente_interacoes_criado_idx on agente_interacoes (criado_em desc);

alter table acoes_aprovacao enable row level security;
alter table agente_interacoes enable row level security;
