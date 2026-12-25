// [S04-AG] Agente Sentinela (núcleo) › Resultado
const ent = $('Preparar entrada').first().json;
const v = $('Validar saída').isExecuted ? $('Validar saída').first().json : $('Saída segura (falha do agente)').first().json;
const id = $input.first().json.id;
return [{ json: {
  interacao_id: id != null ? String(id) : null,
  modo: ent.modo, origem: ent.origem, chat_id: ent.chat_id, sessao: ent.sessao, incidente_id: ent.incidente_id,
  suspeita_injecao: ent.suspeita_injecao, saida: v.saida, ferramentas: v.ferramentas, duracao_ms: v.duracao_ms, erro: v.erro,
} }];
