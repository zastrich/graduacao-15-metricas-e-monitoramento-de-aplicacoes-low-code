// [S03] Diagnóstico proativo de incidentes › Resultado do diagnóstico
const m = $('Montar diagnóstico').first().json;
const t = $('Enviar diagnóstico').isExecuted ? $('Enviar diagnóstico').first().json : null;
return [{ json: { ...m, enviado: !!(t && (t.ok === true || t.message_id || t.result)), erro_envio: t && t.error ? String(t.error.message ?? t.error).slice(0, 200) : null } }];
