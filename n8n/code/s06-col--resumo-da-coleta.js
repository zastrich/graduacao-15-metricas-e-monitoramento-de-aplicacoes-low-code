// [S06-COL] Coletar tokens do agente › Resumo da coleta
return [{ json: { coletadas: $input.all().filter((i) => i.json.id).length } }];
