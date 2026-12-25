// [S05] Executar ação aprovada › Entrada
const j = $input.first().json;
const e = j.body && typeof j.body === 'object' ? j.body : j;
return [{ json: { pedido_id: String(e.pedido_id ?? '').replace(/\D/g, '') } }];
