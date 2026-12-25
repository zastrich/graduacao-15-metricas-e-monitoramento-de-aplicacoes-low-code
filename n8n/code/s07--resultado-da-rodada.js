// [S07] Avaliação de qualidade do agente › Resultado da rodada
const r = $('Resumo da avaliação').first().json;
const { texto, ...resto } = r;
return [{ json: resto }];
