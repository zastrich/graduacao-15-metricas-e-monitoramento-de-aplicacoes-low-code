// [S01] Indexar base de conhecimento › Resumo
const r = $('Planejar indexação').first().json.resumo;
const apagados = $('Apagar versões antigas').first().json.trechos_apagados || 0;
const gravados = $('Gravar no pgvector').isExecuted ? $('Gravar no pgvector').all().length : 0;
return [{ json: { ...r, trechos_apagados: apagados, trechos_gravados: gravados } }];
