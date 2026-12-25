// [DEMO-EST] Estoque de demonstração › Item processado
const p = $('Novo item').first().json.body || {};
return [{ json: { ok: true, item: String(p.pedido ?? p.item ?? 'sem-id').slice(0, 40), resultado: $input.first().json.resultado, processado_em: new Date().toISOString() } }];
