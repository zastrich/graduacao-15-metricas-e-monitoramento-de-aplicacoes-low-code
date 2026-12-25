// [S06] Métricas e painel › Destino: API
const b = $json.body || {};
return [{ json: b.resumo === true ? { destino: 'telegram', coletar: true, horas: 24 } : { destino: 'json', coletar: b.coletar !== false, horas: Math.min(168, Math.max(1, parseInt(b.horas, 10) || 168)) } }];
