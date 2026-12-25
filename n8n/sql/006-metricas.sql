-- Sentinela, etapa 7: indicadores (seção 5 da proposta) e avaliação de qualidade (S07).
--  * avaliacoes: uma linha por pergunta do conjunto de referência em cada rodada do S07;
--  * sentinela_metricas(horas, preço entrada, preço saída): todos os indicadores em um JSON,
--    usado pelo relatório diário, pelo painel e pelo webhook de métricas (S06).
-- A saúde dos workflows (taxa de sucesso e duração por workflow) vem da API do n8n, no S06.

create table if not exists avaliacoes (
  id bigserial primary key,
  rodada text not null,
  pergunta_id text not null,
  tipo text not null check (tipo in ('com_base', 'sem_base', 'metrica')),
  pergunta text not null,
  esperado jsonb not null default '[]'::jsonb,
  resposta text,
  fontes jsonb not null default '[]'::jsonb,
  ferramentas jsonb not null default '[]'::jsonb,
  acerto_fonte boolean,
  recusa_correta boolean,
  usou_ferramenta_esperada boolean,
  fidelidade numeric(3, 2),
  justificativa text,
  interacao_id bigint references agente_interacoes (id) on delete set null,
  duracao_ms integer,
  criado_em timestamptz not null default now()
);
create index if not exists avaliacoes_rodada_idx on avaliacoes (rodada, criado_em);
alter table avaliacoes enable row level security;

-- Preços em USD por 1 milhão de tokens: valores de referência para a ESTIMATIVA de custo;
-- ajuste aos preços vigentes do modelo na chamada (parâmetros) quando necessário.
create or replace function sentinela_metricas(p_horas integer default 168, p_preco_entrada numeric default 0.10, p_preco_saida numeric default 0.40)
returns jsonb
language sql
stable
as $$
with
janela as (select now() - make_interval(hours => p_horas) as desde),
ai as (
  select a.* from agente_interacoes a, janela j
  where a.criado_em >= j.desde and a.origem <> 'avaliacao'
),
inc as (select i.* from incidentes i, janela j where i.ultima_em >= j.desde),
acoes as (
  select a.* from acoes_aprovacao a, janela j
  where a.criado_em >= j.desde and a.alvo_workflow not like '[TESTE]%'
),
ultima_rodada as (
  select rodada from avaliacoes order by criado_em desc limit 1
),
rodadas as (
  select rodada, min(criado_em) as em, count(*) as perguntas,
    round(100.0 * avg(acerto_fonte::int) filter (where tipo = 'com_base'), 1) as acerto_fonte_pct,
    round(100.0 * avg(recusa_correta::int), 1) as recusa_correta_pct,
    round(avg(fidelidade), 2) as fidelidade_media
  from avaliacoes group by rodada order by min(criado_em) desc limit 10
)
select jsonb_build_object(
  'periodo_horas', p_horas,
  'gerado_em', now(),
  'precos_usd_por_milhao', jsonb_build_object('entrada', p_preco_entrada, 'saida', p_preco_saida),
  'agente', (
    select jsonb_build_object(
      'interacoes', count(*),
      'por_origem', coalesce((select jsonb_object_agg(origem, n) from (select origem, count(*) as n from ai group by origem) o), '{}'::jsonb),
      'duracao_p50_ms', round(percentile_cont(0.5) within group (order by duracao_ms)),
      'duracao_p95_ms', round(percentile_cont(0.95) within group (order by duracao_ms)),
      'taxa_fonte_citada_pct', round(100.0 * avg((jsonb_array_length(fontes) > 0)::int), 1),
      'taxa_insuficiente_pct', round(100.0 * avg(informacao_insuficiente::int), 1),
      'taxa_revisao_humana_pct', round(100.0 * avg(revisao_humana::int), 1),
      'confianca_media', round(avg(confianca), 2),
      'erros', count(*) filter (where erro is not null),
      'usos_modelo_reserva', count(*) filter (where usou_reserva),
      'suspeitas_injecao', count(*) filter (where suspeita_injecao),
      'com_tokens', count(*) filter (where tokens_entrada is not null),
      'tokens_entrada', coalesce(sum(tokens_entrada), 0),
      'tokens_saida', coalesce(sum(tokens_saida), 0),
      'tokens_medios_por_resposta', round(avg(tokens_entrada + tokens_saida)),
      'custo_estimado_usd', round((coalesce(sum(tokens_entrada), 0) * p_preco_entrada + coalesce(sum(tokens_saida), 0) * p_preco_saida) / 1000000.0, 4),
      'feedback_positivo', count(*) filter (where feedback = 1),
      'feedback_negativo', count(*) filter (where feedback = -1)
    ) from ai
  ),
  'agente_por_dia', coalesce((
    select jsonb_agg(jsonb_build_object('dia', dia, 'interacoes', n, 'p50_ms', p50, 'p95_ms', p95) order by dia)
    from (
      select (criado_em at time zone 'America/Sao_Paulo')::date as dia, count(*) as n,
        round(percentile_cont(0.5) within group (order by duracao_ms)) as p50,
        round(percentile_cont(0.95) within group (order by duracao_ms)) as p95
      from ai group by 1
    ) d
  ), '[]'::jsonb),
  'incidentes', (
    select jsonb_build_object('total', count(*), 'recorrentes', count(*) filter (where ocorrencias > 1), 'ocorrencias', coalesce(sum(ocorrencias), 0))
    from inc
  ),
  'incidentes_por_causa', coalesce((
    select jsonb_agg(jsonb_build_object('causa', causa, 'incidentes', n, 'ocorrencias', oc) order by n desc, causa)
    from (select causa, count(*) as n, sum(ocorrencias) as oc from inc group by causa) c
  ), '[]'::jsonb),
  'incidentes_por_severidade', coalesce((select jsonb_object_agg(severidade, n) from (select severidade, count(*) as n from inc group by severidade) s), '{}'::jsonb),
  'supervisao', (
    select jsonb_build_object(
      'propostas', count(*),
      'pendentes', count(*) filter (where status = 'pendente'),
      'aprovadas', count(*) filter (where status in ('aprovada', 'executada', 'falhou')),
      'recusadas', count(*) filter (where status = 'recusada'),
      'expiradas', count(*) filter (where status = 'expirada'),
      'executadas', count(*) filter (where status = 'executada'),
      'falharam', count(*) filter (where status = 'falhou'),
      -- MTTA: do pedido à decisão humana
      'mtta_mediana_s', round(percentile_cont(0.5) within group (order by extract(epoch from decidido_em - criado_em)) filter (where decidido_em is not null)),
      -- MTTR: da primeira ocorrência do incidente à ação executada com sucesso (aproximação)
      'mttr_mediana_s', (
        select round(percentile_cont(0.5) within group (order by extract(epoch from a2.executado_em - i2.primeira_em)))
        from acoes a2 join incidentes i2 on i2.id = a2.incidente_id
        where a2.status = 'executada' and a2.executado_em is not null
      )
    ) from acoes
  ),
  'qualidade', coalesce((
    select jsonb_build_object(
      'rodada', r.rodada,
      'em', min(v.criado_em),
      'perguntas', count(*),
      'acerto_fonte_pct', round(100.0 * avg(v.acerto_fonte::int) filter (where v.tipo = 'com_base'), 1),
      'recusa_correta_pct', round(100.0 * avg(v.recusa_correta::int), 1),
      'recusa_correta_sem_base_pct', round(100.0 * avg(v.recusa_correta::int) filter (where v.tipo = 'sem_base'), 1),
      'falsas_recusas', count(*) filter (where v.tipo <> 'sem_base' and v.recusa_correta = false),
      'ferramenta_esperada_pct', round(100.0 * avg(v.usou_ferramenta_esperada::int) filter (where v.tipo = 'metrica'), 1),
      'fidelidade_media', round(avg(v.fidelidade), 2),
      'duracao_media_ms', round(avg(v.duracao_ms))
    )
    from avaliacoes v join ultima_rodada r on r.rodada = v.rodada group by r.rodada
  ), '{}'::jsonb),
  'qualidade_historico', coalesce((
    select jsonb_agg(jsonb_build_object('rodada', rodada, 'em', em, 'perguntas', perguntas, 'acerto_fonte_pct', acerto_fonte_pct,
      'recusa_correta_pct', recusa_correta_pct, 'fidelidade_media', fidelidade_media) order by em)
    from rodadas
  ), '[]'::jsonb)
);
$$;
