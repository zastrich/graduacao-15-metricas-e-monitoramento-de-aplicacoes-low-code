-- Sentinela, etapa 6: falhas controladas para o workflow [DEMO] (testes e vídeo).
-- O nó "Processar pedido" do DEMO chama demo_processar(): com uma falha ativa a função
-- levanta a exceção com a mensagem típica da causa; sem falha ativa devolve 'ok'.
-- Como o reprocessamento do n8n recomeça no nó que falhou, desligar a falha e reprocessar
-- simula "causa resolvida → execução recuperada".

create table if not exists falhas_simuladas (
  causa text primary key check (causa in ('credencial', 'limite', 'indisponibilidade', 'saldo', 'dados', 'timeout')),
  ativa boolean not null default false,
  mensagem text not null,
  atualizado_em timestamptz not null default now()
);

insert into falhas_simuladas (causa, mensagem) values
  ('credencial', '401 Unauthorized: invalid API key for the orders service'),
  ('limite', '429 Too Many Requests: rate limit exceeded on the orders service'),
  ('indisponibilidade', '503 Service Unavailable: orders service is overloaded'),
  ('saldo', '402 Payment Required: insufficient balance on the orders account'),
  ('dados', 'Validation failed: field "quantidade" is required in the order payload'),
  ('timeout', 'Request timed out after 30000ms (ETIMEDOUT) calling the orders service')
on conflict (causa) do nothing;

create or replace function demo_processar() returns text
language plpgsql as $$
declare
  m text;
begin
  select mensagem into m from falhas_simuladas where ativa order by atualizado_em desc limit 1;
  if m is not null then
    raise exception '%', m;
  end if;
  return 'ok';
end $$;

alter table falhas_simuladas enable row level security;
