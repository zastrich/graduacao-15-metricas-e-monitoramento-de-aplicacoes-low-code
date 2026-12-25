// [DEMO] Pedidos de demonstração › Pedido processado
const p = $('Novo pedido').first().json.body || {};
return [{ json: { ok: true, pedido: String(p.pedido ?? p.pedido ?? 'sem-id').slice(0, 40), resultado: $input.first().json.resultado, processado_em: new Date().toISOString() } }];
