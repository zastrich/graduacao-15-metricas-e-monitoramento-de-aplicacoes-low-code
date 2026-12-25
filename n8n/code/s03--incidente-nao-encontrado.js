// [S03] Diagnóstico proativo de incidentes › Incidente não encontrado
return [{ json: { erro: 'Incidente "' + $('Entrada do diagnóstico').first().json.incidente_id + '" não encontrado.', enviado: false } }];
