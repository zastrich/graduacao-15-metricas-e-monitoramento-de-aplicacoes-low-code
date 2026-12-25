-- Sentinela, etapa 8: no máximo um pedido em aberto por ação e incidente.
-- Achado do e2e: um incidente recorrente é diagnosticado na 1ª e na 3ª ocorrência; cada diagnóstico
-- pedia para reprocessar uma execução diferente do mesmo incidente (dois pedidos no Telegram).
-- Com este índice, o segundo pedido devolve o primeiro ("pedido_ja_pendente").
create unique index if not exists acoes_aprovacao_pendente_incidente_unq
  on acoes_aprovacao (acao, incidente_id)
  where status = 'pendente' and incidente_id is not null;
