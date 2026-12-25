-- Sentinela, etapa 5: ajustes em agente_interacoes para o agente (S03/S04).
--  * origem 'api': perguntas pelo webhook protegido (testes e2e e clientes externos);
--  * confianca numérica (0 a 1), para média e faixas no painel;
--  * saída estruturada completa, ação sugerida e marcações dos guardrails.
-- Idempotente: pode ser aplicado de novo sem efeito.

alter table agente_interacoes drop constraint if exists agente_interacoes_origem_check;
alter table agente_interacoes
  add constraint agente_interacoes_origem_check check (origem in ('telegram', 'proativo', 'avaliacao', 'api'));

do $$
begin
  if (select data_type from information_schema.columns
      where table_name = 'agente_interacoes' and column_name = 'confianca') <> 'numeric' then
    alter table agente_interacoes
      alter column confianca type numeric(3, 2) using nullif(confianca, '')::numeric;
  end if;
end $$;

alter table agente_interacoes add column if not exists modo text not null default 'pergunta';
alter table agente_interacoes add column if not exists revisao_humana boolean not null default false;
alter table agente_interacoes add column if not exists suspeita_injecao boolean not null default false;
alter table agente_interacoes add column if not exists acao_sugerida jsonb;
alter table agente_interacoes add column if not exists saida jsonb;
alter table agente_interacoes add column if not exists usuario text;
alter table agente_interacoes add column if not exists feedback_em timestamptz;

create index if not exists agente_interacoes_chat_idx on agente_interacoes (chat_id, criado_em desc);
