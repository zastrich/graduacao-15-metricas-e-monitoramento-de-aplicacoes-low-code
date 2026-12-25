// [S03] Diagnóstico proativo de incidentes › Entrada do diagnóstico
const j = $input.first().json;
const e = j.body && typeof j.body === 'object' ? j.body : j;
return [{ json: { incidente_id: String(e.incidente_id ?? '').replace(/\D/g, ''), enviar: e.enviar !== false && e.enviar !== 'false' } }];
