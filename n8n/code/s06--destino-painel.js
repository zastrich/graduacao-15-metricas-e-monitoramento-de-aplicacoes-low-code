// [S06] Métricas e painel › Destino: painel
return [{ json: { destino: 'painel', coletar: false, horas: Math.min(168, Math.max(1, parseInt($json.query?.horas, 10) || 168)) } }];
