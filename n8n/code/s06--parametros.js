// [S06] Métricas e painel › Parâmetros
const n = ['Destino: relatório', 'Destino: painel', 'Destino: API'].find((x) => $(x).isExecuted);
return [{ json: { ...$(n).first().json, coletadas: $('Coletar tokens (S06-COL)').isExecuted ? ($('Coletar tokens (S06-COL)').first().json.coletadas ?? null) : null } }];
