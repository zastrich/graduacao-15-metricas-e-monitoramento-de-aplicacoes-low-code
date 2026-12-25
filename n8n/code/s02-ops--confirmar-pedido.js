// [S02] Ferramentas ops › Confirmar pedido
const r = $input.first().json;
const p = $('Registrar pedido?').first().json.pedido;
return [{ json: {
  status: r.novo ? 'pedido_registrado' : 'pedido_ja_pendente',
  pedido_id: String(r.id),
  acao: p.acao,
  alvo: p.alvo_workflow + (p.alvo_execucao_id ? ' (execução ' + p.alvo_execucao_id + ')' : ''),
  mensagem: 'Pedido #' + r.id + (r.novo ? ' registrado' : ' já estava pendente') + '. Nada foi executado: a ação depende de aprovação humana no Telegram.',
} }];
