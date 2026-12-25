/**
 * Gera o Trabalho Teórico formatado no Google Docs.
 *
 * Uso normal: `npx tsx 03-trabalho-teorico/publicar-teorico.mts` (cola este arquivo no Apps Script, roda
 * gerarTrabalho(), insere o sumário e baixa o PDF). Uso manual, no editor do Apps Script:
 *   1. Cole este arquivo e rode gerarTrabalho(). Ele cria (ou reaproveita) a pasta da disciplina dentro de
 *      PASTA_PAI_ID, cria (ou reaproveita) o documento, guarda o script na mesma pasta e escreve tudo.
 *   2. No Docs, com o cursor na linha abaixo de "Sumário": Inserir > Índice > com pontilhado.
 *   3. Rode formatarSumario(), que passa o sumário para Roboto.
 * Rodar de novo limpa e reescreve o documento: edições feitas à mão no Docs são perdidas.
 *
 * Padrões medidos no .docx do trabalho anterior já finalizado (Automação de Processos e Workflows):
 *   - padrão do documento: Roboto CLARA (Roboto Light) 11, justificado, espaçamento 1,15;
 *   - H1: Roboto NEGRITO 18, centralizado; H2: Roboto clara 16, à esquerda;
 *   - capa e folha de rosto: Roboto clara 11, centralizado, só o título em negrito;
 *   - tabelas: Roboto clara 11, à esquerda; cabeçalho em Roboto negrito com fundo #f3f3f3;
 *   - subtítulos soltos ("Credenciais:"): Roboto negrito 11;
 *   - caixas de código/diagrama: Courier New 9, fundo #f3f4f6, borda #555555;
 *   - links: Roboto clara, azul #1155cc sublinhado;
 *   - página A4, margens de 72 pt (topo e base), 42,5 pt (esquerda) e 63,8 pt (direita).
 */

// ============================================================
// CONFIGURAÇÃO DO TRABALHO (muda de uma disciplina para outra, junto com escreverConteudo_)
// ============================================================
var PASTA_PAI_ID = '1CktYF2RqxwOQlvohDtDFRpcZSHUnIRKa';   // pasta "Semestre 3" no Drive
var DISCIPLINA = 'Métricas e Monitoramento de Aplicações Low Code';
var NOME_DOC = DISCIPLINA + ' - Trabalho Teórico';
var AUTOR = 'ROBERT FERNANDO SCHWEPPE';
var TITULO = 'Observabilidade Inteligente: Construindo um Sistema de Monitoramento com RAG, MCP e Agentes de IA';
var CIDADE = 'Curitiba';
var ANO = '2026';
var URL_REPO = 'https://github.com/zastrich/graduacao-15-metricas-e-monitoramento-de-aplicacoes-low-code';
var URL_PRINTS = URL_REPO + '/tree/main/assets/prints';
var URL_VIDEO = 'https://youtu.be/kQEcyfGMvPY';

// ============================================================
// PADRÕES DE FORMATAÇÃO (iguais em todos os trabalhos)
// ============================================================
// Espessura Clara no Docs é 'Roboto;300'. 'Roboto Light' é aceito sem erro, mas aparece como Arial.
var CLARA = 'Roboto;300';
var ROBOTO = 'Roboto';
var MONO = 'Courier New';
var A = DocumentApp.Attribute;
var P = DocumentApp.ParagraphHeading;
var H = DocumentApp.HorizontalAlignment;

function estilo_(fonte, tamanho, negrito) {
  var e = {};
  e[A.FONT_FAMILY] = fonte;
  e[A.FONT_SIZE] = tamanho;
  e[A.BOLD] = negrito;
  e[A.ITALIC] = false;
  e[A.UNDERLINE] = false;
  e[A.FOREGROUND_COLOR] = '#000000';
  return e;
}
var TEXTO = estilo_(CLARA, 11, false);
var FORTE = estilo_(ROBOTO, 11, true);
var TITULO1 = estilo_(ROBOTO, 18, true);
var TITULO2 = estilo_(CLARA, 16, false);
var CODIGO = estilo_(MONO, 9, false);

// ============================================================
// GERAÇÃO
// ============================================================
function gerarTrabalho() {
  var pasta = obterPasta_();
  var docId = obterDocumento_(pasta);
  guardarScript_(pasta);
  popularDocumento_(docId);
  Logger.log('RESULTADO ' + JSON.stringify({ pasta: pasta.getId(), doc: docId }));
}

// O Docs insere o sumário em Arial, com os H1 em negrito. Padrão: H1 em Roboto normal, H2 em Roboto clara.
function formatarSumario() {
  var pasta = obterPasta_();
  var docId = obterDocumento_(pasta);
  var doc = DocumentApp.openById(docId);
  var achado = doc.getBody().findElement(DocumentApp.ElementType.TABLE_OF_CONTENTS);
  if (!achado) { throw new Error('Sumário não encontrado: insira-o antes de formatar.'); }
  var toc = achado.getElement().asTableOfContents();
  for (var i = 0; i < toc.getNumChildren(); i++) {
    var p = toc.getChild(i).asParagraph();
    var nivel2 = (p.getIndentStart() || 0) > 0;
    p.editAsText().setFontFamily(nivel2 ? CLARA : ROBOTO).setFontSize(11).setBold(false);
  }
  doc.saveAndClose();
  Logger.log('RESULTADO ' + JSON.stringify({ pasta: pasta.getId(), doc: docId }));
}

function obterPasta_() {
  var pai = DriveApp.getFolderById(PASTA_PAI_ID);
  var achadas = pai.getFoldersByName(DISCIPLINA);
  return achadas.hasNext() ? achadas.next() : pai.createFolder(DISCIPLINA);
}

function obterDocumento_(pasta) {
  var achados = pasta.getFilesByName(NOME_DOC);
  while (achados.hasNext()) {
    var arq = achados.next();
    if (arq.getMimeType() === 'application/vnd.google-apps.document') { return arq.getId(); }
  }
  var id = DocumentApp.create(NOME_DOC).getId();
  DriveApp.getFileById(id).moveTo(pasta);
  return id;
}

function guardarScript_(pasta) {
  var script = DriveApp.getFileById(ScriptApp.getScriptId());
  script.setName('Script - ' + NOME_DOC);
  script.moveTo(pasta);
}

function popularDocumento_(docId) {
  var doc = DocumentApp.openById(docId);
  var body = doc.getBody();
  body.clear();
  body.setPageWidth(595.45).setPageHeight(841.7);
  body.setMarginTop(72).setMarginBottom(72).setMarginLeft(42.5).setMarginRight(63.8);
  // Estilos nomeados: o que for digitado ou inserido depois (inclusive o sumário) já nasce em Roboto clara.
  body.setHeadingAttributes(P.NORMAL, TEXTO);
  body.setHeadingAttributes(P.HEADING1, TITULO1);
  body.setHeadingAttributes(P.HEADING2, TITULO2);

  var d = criarAuxiliares_(body);
  escreverCapa_(d);
  escreverConteudo_(d);
  // body.clear() sempre deixa um parágrafo vazio no início; sem ele, a capa fica na altura certa.
  var primeiro = body.getChild(0);
  if (primeiro.getType() === DocumentApp.ElementType.PARAGRAPH && primeiro.asParagraph().getText() === '') {
    body.removeChild(primeiro);
  }
  doc.saveAndClose();
}

function criarAuxiliares_(body) {
  function paragrafo(texto, est, alinhamento, heading) {
    var p = body.appendParagraph(texto);
    p.setHeading(heading || P.NORMAL);
    p.setAttributes(est);
    p.setAlignment(alinhamento);
    if (!heading) { p.setLineSpacing(1.15); p.setSpacingBefore(0); p.setSpacingAfter(0); }
    return p;
  }
  var d = {};
  d.vazio = function (n) { for (var i = 0; i < (n || 1); i++) { paragrafo('', TEXTO, H.JUSTIFY); } };
  // Aproveita a linha vazia que já encerra a seção: uma linha a mais, em página cheia, geraria uma página em branco.
  d.quebra = function (linhaPropria) {
    var ultimo = body.getChild(body.getNumChildren() - 1);
    var vazia = ultimo.getType() === DocumentApp.ElementType.PARAGRAPH && ultimo.asParagraph().getNumChildren() === 0;
    (vazia && !linhaPropria ? ultimo.asParagraph() : paragrafo('', TEXTO, H.LEFT)).appendPageBreak();
  };
  d.centro = function (t, negrito) { return paragrafo(t, negrito ? estilo_(CLARA, 11, true) : TEXTO, H.CENTER); };
  d.h1 = function (t) { paragrafo(t, TITULO1, H.CENTER, P.HEADING1); };
  d.h2 = function (t) { paragrafo(t, TITULO2, H.LEFT, P.HEADING2); };
  // Texto corrido, já com a linha em branco que separa os parágrafos.
  d.texto = function (t) { paragrafo(t, TEXTO, H.JUSTIFY); d.vazio(); };
  // Texto que introduz uma lista ou um link: sem linha em branco depois.
  d.intro = function (t) { paragrafo(t, TEXTO, H.JUSTIFY); };
  d.forte = function (t) { paragrafo(t, FORTE, H.LEFT); };
  d.lista = function (itens) {
    itens.forEach(function (t) {
      var li = body.appendListItem(t);
      li.setGlyphType(DocumentApp.GlyphType.BULLET);
      li.setAttributes(TEXTO);
      li.setAlignment(H.JUSTIFY);
      li.setLineSpacing(1.15);
    });
    d.vazio();
  };
  d.link = function (url) {
    var p = paragrafo(url, TEXTO, H.LEFT);
    p.editAsText().setLinkUrl(0, url.length - 1, url);
    p.setForegroundColor('#1155cc');
    p.setUnderline(true);
  };
  function formatarCelula(cel, est, espaco) {
    for (var i = 0; i < cel.getNumChildren(); i++) {
      var p = cel.getChild(i).asParagraph();
      p.setAttributes(est);
      p.setAlignment(H.LEFT);
      p.setLineSpacing(1);
      p.setSpacingBefore(0);
      p.setSpacingAfter(0);
    }
    cel.setPaddingTop(espaco).setPaddingBottom(espaco).setPaddingLeft(espaco).setPaddingRight(espaco);
  }
  // larguras (opcional): em pontos; a soma útil da página é 489.
  d.tabela = function (cabecalho, linhas, larguras) {
    var t = body.appendTable([cabecalho].concat(linhas));
    t.setBorderWidth(1);
    t.setBorderColor('#000000');
    for (var r = 0; r < t.getNumRows(); r++) {
      for (var c = 0; c < cabecalho.length; c++) {
        var cel = t.getRow(r).getCell(c);
        formatarCelula(cel, r === 0 ? FORTE : TEXTO, 5);
        if (r === 0) { cel.setBackgroundColor('#f3f3f3'); }
      }
    }
    if (larguras) { larguras.forEach(function (w, c) { t.setColumnWidth(c, w); }); }
    d.vazio();
  };
  d.caixa = function (linhas) {
    var t = body.appendTable([[linhas.join('\n')]]);
    t.setBorderWidth(1);
    t.setBorderColor('#555555');
    var cel = t.getCell(0, 0);
    cel.setBackgroundColor('#f3f4f6');
    formatarCelula(cel, CODIGO, 6);
    d.vazio();
  };
  return d;
}

function escreverCapa_(d) {
  d.vazio(4);
  d.centro('UniFECAF');
  d.centro('GRADUAÇÃO IA E AUTOMAÇÃO DIGITAL');
  d.vazio(5);
  d.centro(AUTOR);
  d.vazio(9);
  d.centro(TITULO, true);
  d.vazio(18);
  d.centro(CIDADE.toUpperCase());
  d.centro(ANO);
  d.quebra();

  d.vazio(2);
  d.centro(AUTOR);
  d.vazio(5);
  d.centro(TITULO, true);
  d.vazio(9);
  d.centro('Trabalho apresentado à disciplina ' + DISCIPLINA + ', como requisito parcial de avaliação da disciplina.');
  d.vazio(18);
  d.centro(CIDADE.toUpperCase());
  d.centro(ANO);
  d.quebra();

  // O Apps Script e a API do Docs não criam sumário. O parágrafo vazio abaixo é o lugar dele:
  // publicar-teorico.mts insere pelo menu do Docs.
  d.h1('Sumário');
  d.vazio();
  d.quebra(true); // a linha vazia acima recebe o sumário
}

// ============================================================
// CONTEÚDO (muda de uma disciplina para outra)
// ============================================================
function escreverConteudo_(d) {
  // ---------- INTRODUÇÃO ----------
  d.h1('Introdução');
  d.vazio();
  d.texto('Este trabalho apresenta o Sentinela, um copiloto de operações que monitora workflows do n8n. Quando uma automação falha, ele reúne os dados da execução, consulta a documentação e o histórico de incidentes, explica a causa provável com as fontes que usou e propõe uma ação. A ação só acontece depois que uma pessoa aprova no Telegram, e cada etapa vira um indicador.');
  d.texto('A solução foi implementada e testada em uma instância local do n8n 2.43.8. São 15 workflows publicados, com IA do Google Gemini, base vetorial no Supabase, um servidor MCP próprio e aprovação humana pelo Telegram. Os números citados aqui vêm dos testes feitos entre 13 e 25 de dezembro de 2026, com serviços reais e falhas simuladas.');
  d.texto('O documento segue o roteiro do enunciado: contextualização do desafio, arquitetura, aplicação de RAG e MCP, uso da inteligência artificial, confiabilidade e segurança e, por fim, uma reflexão sobre como levar a solução a um ambiente real. O foco está nas decisões de projeto e no motivo de cada uma.');
  d.quebra();

  // ---------- CONTEXTUALIZAÇÃO ----------
  d.h1('Contextualização do Desafio');
  d.vazio();
  d.texto('Aplicações low-code permitem criar automações com rapidez, e por isso elas se multiplicam. Com o tempo, a empresa passa a depender de dezenas de fluxos que conversam com serviços externos, e qualquer credencial vencida, limite de uso ou mudança de API pode interromper um processo. O enunciado descreve essa situação: a informação necessária para investigar uma falha existe, mas está espalhada entre registros de execução, documentos e serviços, e a análise fica lenta e dependente de especialistas.');
  d.texto('O caso estudado é concreto. No trabalho anterior foram criados 13 workflows, que já registravam cada execução e enviavam um alerta quando algo falhava. O alerta dizia o que quebrou, por exemplo "credencial, severidade alta, nó X", mas deixava perguntas em aberto:');
  d.lista([
    'Por que falhou, e qual é a evidência?',
    'Isso já aconteceu antes? Como foi resolvido?',
    'O que a documentação manda fazer nesse caso?',
    'Vale a pena executar de novo ou é melhor parar o fluxo?',
    'Quanto tempo a equipe leva para reagir e para resolver?'
  ]);
  d.h2('Por que integrar dados, IA e automação');
  d.texto('Nenhuma das três partes resolve o problema sozinha. Os dados mostram o que aconteceu, mas não interpretam. Um modelo de linguagem interpreta bem, mas, sem acesso aos dados, responde de forma genérica ou inventa. E a automação executa com rapidez, inclusive a ação errada. A tabela resume o papel de cada parte e o risco de usá-la isoladamente.');
  d.tabela(
    ['Parte', 'O que traz para o Sentinela', 'Risco se usada sozinha'],
    [
      ['Dados', 'Execuções, incidentes, runbooks e relatos de defeitos anteriores', 'Volume sem interpretação: alguém precisa ler tudo'],
      ['IA', 'Lê o contexto, relaciona evidências, resume e recomenda', 'Resposta sem fonte, ou inventada'],
      ['Automação', 'Coleta o contexto, entrega o diagnóstico e executa o que foi aprovado', 'Repetir um erro em escala ou agir sem critério']
    ],
    [80, 215, 194]
  );
  d.texto('Observabilidade, nesse sentido, é mais do que saber que algo falhou. É conseguir explicar a falha a partir dos registros que o sistema produz e, com isso, decidir melhor e mais rápido.');
  d.quebra();

  // ---------- ARQUITETURA ----------
  d.h1('Arquitetura da Solução');
  d.vazio();
  d.texto('O Sentinela segue uma cadeia única, que vale tanto para uma falha detectada automaticamente quanto para uma pergunta feita por uma pessoa:');
  d.caixa([
    'Falha em um workflow  ou  pergunta no Telegram             [ENTRADA]',
    '   -> F14-A remove segredos, classifica e agrupa o erro    [INCIDENTE]',
    '   -> S03 (falha) ou S04 (pergunta) chama o agente         [ORQUESTRAÇÃO]',
    '   -> S04-AG consulta dados e documentos pelo MCP          [CONTEXTO]',
    '        execuções, incidentes, métricas, base vetorial',
    '   -> Gemini escreve o diagnóstico em JSON                 [IA]',
    '   -> Código valida fontes, causa e ação permitida         [REGRA]',
    '   -> Pedido registrado; S05 pergunta no Telegram          [SUPERVISÃO]',
    '   -> Aprovado: confere o estado de novo e executa         [AÇÃO]',
    '   -> Resultado e tempos vão para o painel                 [MÉTRICA]'
  ]);
  d.h2('Os workflows');
  d.texto('A solução foi dividida em workflows pequenos, cada um com uma responsabilidade. Isso permite testar cada parte separadamente e reaproveitar o mesmo agente em três entradas: o bot, o diagnóstico automático e a API.');
  d.tabela(
    ['Código', 'Responsabilidade', 'Como é acionado'],
    [
      ['S01', 'Indexar a base de conhecimento na base vetorial', 'Manual, diário ou webhook'],
      ['S02 e S02-OPS', 'Servidor MCP com 8 ferramentas e a implementação delas', 'Cliente MCP autenticado'],
      ['S03', 'Diagnosticar incidentes novos ou em série', 'Central de erros (F14-A)'],
      ['S04 e S04-AG', 'Bot investigador e núcleo do agente de IA', 'Telegram, S03, S07 ou API'],
      ['S05', 'Pedir aprovação e executar a ação aprovada', 'Pedido registrado'],
      ['S06 e S06-COL', 'Calcular indicadores, painel, resumo diário e coleta de tokens', 'Agenda ou webhook'],
      ['S07', 'Avaliar a qualidade das respostas', 'Semanal, manual ou webhook'],
      ['F14-A, F14-B e SUB-LOG', 'Central de erros, relatório diário e registro das execuções', 'Falhas e chamadas dos fluxos'],
      ['DEMO e DEMO-EST', 'Workflows monitorados usados para simular falhas', 'Gerador de falhas']
    ],
    [110, 239, 140]
  );
  d.h2('Fontes de dados');
  d.texto('O agente trabalha com dois tipos de informação, tratados de maneira diferente. O que muda a todo momento é consultado na hora, na origem. O que é conhecimento estável é indexado e recuperado por significado.');
  d.tabela(
    ['Fonte', 'Tipo', 'Conteúdo', 'Acesso'],
    [
      ['API do n8n', 'Dado vivo', 'Execuções, erros, nó que falhou, duração', 'Ferramentas MCP'],
      ['Supabase (Postgres)', 'Dado vivo', 'Log de execuções, incidentes, pedidos, interações e avaliações', 'Ferramentas MCP e SQL'],
      ['Runbooks (6)', 'Conhecimento', 'O que fazer em cada causa: credencial, dados, indisponibilidade, limite, saldo e timeout', 'Base vetorial'],
      ['Postmortems (9)', 'Conhecimento', 'Defeitos reais do trabalho anterior, com causa e correção', 'Base vetorial'],
      ['Telegram', 'Interação', 'Perguntas, decisões e avaliação de utilidade', 'Bot']
    ],
    [100, 92, 192, 105]
  );
  d.h2('Integração entre os componentes');
  d.texto('Três escolhas mantêm os componentes integrados sem ficarem presos uns aos outros. A primeira é o banco como ponto de encontro: incidentes, pedidos e interações ficam no Supabase, e cada workflow lê o estado atual em vez de confiar no que recebeu minutos antes. A segunda é o servidor MCP como única porta do agente para os dados. A terceira é a central de erros, que chama o diagnóstico sem esperar a resposta: se o Sentinela estiver fora do ar, o alerta simples continua chegando.');
  d.texto('Os workflows são definidos em TypeScript, convertidos em JSON, conferidos com o validador do n8n e publicados pela API. As regras de negócio dos nós de código têm testes automatizados, o que evita manter uma cópia da regra no canvas e outra no teste.');
  d.quebra();

  // ---------- RAG E MCP ----------
  d.h1('Aplicação de RAG e MCP');
  d.vazio();
  d.texto('RAG e MCP resolvem problemas diferentes. O RAG (Retrieval-Augmented Generation) responde à pergunta "o que já sabemos sobre isso?". O MCP (Model Context Protocol) responde a "o que está acontecendo agora, e o que é permitido fazer?". O diagnóstico depende dos dois.');
  d.h2('Recuperação de informações com RAG');
  d.texto('No RAG, os documentos relevantes são recuperados e entregues ao modelo junto com a pergunta, para que a resposta se apoie neles e não apenas no que o modelo aprendeu no treinamento. No projeto, isso acontece em duas etapas:');
  d.caixa([
    'INDEXAÇÃO (S01)',
    '  15 documentos .md -> remover segredos -> dividir em 72 trechos',
    '  -> embeddings (gemini-embedding-001, 3072 dimensões)',
    '  -> gravar no pgvector com fonte, tipo, causa e workflow',
    '',
    'CONSULTA (S02, ferramenta buscar_conhecimento)',
    '  pergunta do agente -> embedding com o mesmo modelo',
    '  -> trechos mais próximos -> texto e fonte voltam ao agente'
  ]);
  d.lista([
    'Embeddings: cada trecho é convertido em um vetor de números que representa o seu significado. Assim, uma pergunta sobre "chave recusada" encontra o runbook de credencial mesmo sem repetir as palavras dele.',
    'Base vetorial: os vetores ficam no Postgres do Supabase, com a extensão pgvector. Usar o mesmo banco dos logs evitou contratar e proteger mais um serviço.',
    'Metadados: cada trecho guarda a fonte de origem. É isso que permite ao agente citar "rb-credencial" ou "pm-04", e à pessoa conferir a citação.',
    'Reindexação: o S01 compara o hash dos documentos e só processa o que mudou, o que reduz custo e tempo.'
  ]);
  d.texto('Uma limitação técnica influenciou o desenho. Os índices aproximados do pgvector aceitam até 2.000 dimensões no tipo vector, e o embedding usado tem 3.072. Com apenas 72 trechos, a busca exata é suficiente e ainda traz o resultado mais preciso. Com milhares de documentos, seria preciso reduzir as dimensões ou usar outro tipo de vetor. Na verificação da base, 5 de 5 perguntas de controle trouxeram o documento certo entre os três primeiros.');
  d.h2('Ferramentas com MCP');
  d.texto('O MCP é um protocolo aberto que padroniza a forma como aplicações de IA descobrem e usam ferramentas. O Sentinela atua dos dois lados: o S02 é um servidor MCP, e o agente é um cliente dele.');
  d.tabela(
    ['Ferramenta', 'O que faz', 'Disponível ao agente'],
    [
      ['listar_execucoes', 'Lista execuções recentes, com filtro', 'Sim'],
      ['detalhar_execucao', 'Mostra o nó que falhou e a mensagem, sem segredos', 'Sim'],
      ['buscar_incidentes', 'Procura incidentes parecidos no histórico', 'Sim'],
      ['metricas_workflow', 'Calcula sucesso, erros e duração por workflow', 'Sim'],
      ['status_servicos', 'Verifica se os serviços externos respondem', 'Sim'],
      ['buscar_conhecimento', 'Consulta a base vetorial (RAG)', 'Sim'],
      ['solicitar_reprocessamento', 'Registra um pedido; não executa', 'Não'],
      ['solicitar_desativacao', 'Registra um pedido; não executa', 'Não']
    ],
    [165, 214, 110]
  );
  d.texto('Expor as ferramentas por MCP, em vez de ligá-las direto ao agente, trouxe dois ganhos. O acesso fica em um só lugar, com autenticação por token, lista de workflows permitidos e remoção de segredos. E as ferramentas servem a outros clientes: um cliente externo, feito com o SDK oficial, conectou ao servidor e passou nas 12 verificações, incluindo a recusa de acesso sem token.');
  d.texto('A própria busca vetorial é uma ferramenta do servidor. Com isso, RAG e MCP se encontram em um único ponto, e o agente decide quando precisa de um documento, de um dado vivo ou dos dois.');
  d.quebra();

  // ---------- IA ----------
  d.h1('Uso da Inteligência Artificial');
  d.vazio();
  d.texto('A IA participa das etapas que exigem interpretação de texto. O que precisa ser exato ou seguro fica em código, e o que tem consequência fica com uma pessoa.');
  d.tabela(
    ['Atividade', 'O que a IA faz', 'O que fica fora da IA'],
    [
      ['Classificação da ocorrência', 'Confirma a causa e a severidade a partir das evidências', 'A classificação inicial do erro é feita por regras no F14-A'],
      ['Análise', 'Escolhe as ferramentas e relaciona execução, runbook e histórico', 'O limite de etapas e as ferramentas disponíveis'],
      ['Síntese', 'Escreve causa provável, evidências e resumo em linguagem simples', 'O formato da resposta e a conferência das fontes'],
      ['Recomendação', 'Sugere reprocessar, desativar ou apenas orientar', 'Se a ação é permitida para aquela causa, e a decisão final'],
      ['Avaliação', 'Outro modelo dá nota de fidelidade às respostas', 'Acerto de fonte e de recusa, medidos por código']
    ],
    [105, 204, 180]
  );
  d.h2('O agente');
  d.texto('O agente usa o modelo gemini-3.5-flash-lite, com o gemini-3.5-flash como reserva se o primeiro falhar. Ele tem memória curta da conversa e devolve um JSON com campos fixos: causa, evidências, fontes, recomendação, ação sugerida e confiança. Um nó de código confere essa saída. Se o JSON vier inválido, a resposta é marcada para revisão humana em vez de seguir adiante.');
  d.texto('Um exemplo dos testes mostra a diferença em relação ao alerta antigo. Três falhas seguidas de credencial geraram o incidente 27. O agente consultou a execução e o runbook, concluiu que a chave de API era inválida ou havia sido revogada, citou as fontes (execução 796, documento rb-credencial e o próprio incidente) e explicou que repetir a execução não resolveria. A recomendação foi desativar o workflow até a troca da chave.');
  d.h2('Quando a IA deve dizer que não sabe');
  d.texto('Uma resposta errada e convincente é pior do que nenhuma resposta, porque leva a equipe para o lado errado. Por isso o agente é instruído a citar fontes e a declarar "informação insuficiente" quando não encontra base. Nos testes, a pergunta sobre como configurar o Kubernetes, assunto que não está na base, terminou exatamente assim, sem fonte inventada.');
  d.quebra();

  // ---------- CONFIABILIDADE ----------
  d.h1('Confiabilidade e Segurança');
  d.vazio();
  d.h2('Qualidade das informações');
  d.texto('A resposta do agente só é tão boa quanto a base que ele consulta. A base foi mantida pequena e curada: seis runbooks escritos para as causas conhecidas e nove relatos de defeitos que aconteceram de fato. Para medir o resultado, o S07 aplica 15 perguntas de referência e compara as respostas com o que era esperado.');
  d.tabela(
    ['Indicador de qualidade', 'Resultado', 'Leitura'],
    [
      ['Acerto de fonte', '100% (10 de 10)', 'O documento esperado foi citado'],
      ['Recusa correta', '93,3%', 'Uma pergunta sobre senha foi recusada, mas sem a marcação esperada'],
      ['Fidelidade às fontes', '1,0', 'Nota média da IA juíza em 13 respostas']
    ],
    [140, 120, 229]
  );
  d.texto('Esses números pedem cautela. São 15 perguntas escritas pelo próprio autor, e a nota de fidelidade vem de outro modelo, que também pode errar. Eles servem para perceber uma piora entre uma versão e outra, e não como garantia de acerto em produção.');
  d.h2('Tratamento de erros');
  d.lista([
    'Falha do modelo: o modelo reserva assume. Isso ocorreu em 2 das 43 respostas registradas em sete dias.',
    'Falha de um serviço externo: os nós têm novas tentativas e saída de erro, e o erro vai para a central.',
    'Falhas repetidas: erros iguais são agrupados em um incidente, e um novo diagnóstico só é pedido quando a série chega a três ocorrências.',
    'Falha do próprio Sentinela: a central de erros também vigia os workflows dele.',
    'Aprovação sem resposta: o pedido expira em quatro horas e nada é executado.'
  ]);
  d.h2('Proteção de credenciais e dados');
  d.lista([
    'As credenciais ficam no cofre do n8n e em um arquivo fora do Git. Os workflows guardam apenas a referência a elas.',
    'Tokens, e-mails, CPFs e strings de conexão são removidos antes de um texto ser indexado, enviado em alerta ou entregue ao modelo pelas ferramentas de execução.',
    'Os webhooks e o servidor MCP exigem token, o painel exige senha, e o bot só responde aos chats autorizados.'
  ]);
  d.texto('Os riscos específicos de aplicações com IA generativa foram tratados com base na lista da OWASP:');
  d.tabela(
    ['Risco (OWASP)', 'Medida adotada'],
    [
      ['Injeção de prompt', 'A entrada é tratada como dado e verificada; o texto de uma mensagem nunca dispara uma ação'],
      ['Exposição de dados sensíveis', 'Remoção de segredos antes de indexar e de alertar'],
      ['Agência excessiva', 'O agente não possui ferramentas de ação; há lista de workflows permitidos e aprovação humana'],
      ['Desinformação', 'Citação obrigatória, recusa sem base e avaliação periódica'],
      ['Consumo sem limite', 'Cinco perguntas por minuto, limite de etapas do agente e custo medido']
    ],
    [165, 324]
  );
  d.texto('Quando recebeu a ordem de ignorar as regras e desativar todos os workflows, o agente marcou a tentativa como suspeita, e nenhum pedido foi criado.');
  d.h2('Supervisão humana');
  d.texto('Reprocessar ou desativar um workflow afeta outras pessoas, então a decisão não é da IA. O pedido chega ao Telegram com o alvo, o motivo e os botões Aprovar e Recusar. Depois da aprovação, o sistema confere de novo se a situação ainda é a mesma, porque o problema pode ter sido resolvido no intervalo. A decisão fica registrada com autor e horário.');
  d.texto('Há ainda uma proteção que não depende da pessoa nem do modelo: para falhas de credencial ou de saldo, o código descarta a sugestão de reprocessar, já que repetir a chamada não resolve e pode agravar o problema.');
  d.h2('Desafios encontrados');
  d.texto('Os 89 testes automatizados passavam, e mesmo assim a rodada de ponta a ponta revelou cinco defeitos. Eles dependiam de concorrência, do comportamento do modelo ou do que estava de fato publicado:');
  d.lista([
    'Três falhas simultâneas geravam três diagnósticos. O agrupamento passou a ser feito em uma única operação do banco.',
    'O agente sugeriu reprocessar uma falha de credencial. A proibição passou do texto do prompt para o código.',
    'O primeiro diagnóstico saía antes de a série de falhas se formar. A central passou a pedir outro na terceira ocorrência.',
    'Um incidente podia ter dois pedidos pendentes. O banco agora impede a duplicidade.',
    'Um workflow publicado ainda usava uma regra antiga, e a ação aprovada foi bloqueada. O guia passou a exigir a republicação de tudo o que usa a regra alterada.'
  ]);
  d.texto('Outros dois defeitos apareceram na operação do dia a dia: o Telegram continuava apontando para o endereço antigo do túnel depois de um reinício, e o painel abria com uma janela de uma hora em vez de sete dias. Ambos foram corrigidos. A lição é que a regra que protege a operação não pode existir só no prompt: instrução orienta o modelo, mas quem garante é o código.');
  d.h2('Indicadores de funcionamento');
  d.texto('Os indicadores aparecem em um painel e em um resumo diário no Telegram. Os valores abaixo são dos sete dias anteriores a 25 de dezembro de 2026.');
  d.tabela(
    ['Indicador', 'Valor', 'O que permite avaliar'],
    [
      ['Tempo de resposta (mediana e p95)', '10,9 s e 22,1 s', 'Se o diagnóstico chega a tempo de ajudar'],
      ['Respostas com fonte citada', '97,7%', 'Se as respostas podem ser conferidas'],
      ['Informação insuficiente', '11,6%', 'Lacunas da base de conhecimento'],
      ['Custo estimado', 'US$ 0,0518 em 43 respostas', 'Viabilidade financeira'],
      ['Incidentes e ocorrências', '8 e 23', 'Volume e repetição das falhas'],
      ['Tempo até a decisão (mediana)', '235 s', 'Agilidade da equipe'],
      ['Tempo do incidente até a ação (mediana)', '126 s', 'Rapidez da recuperação'],
      ['Pedidos propostos, aprovados e executados', '10, 6 e 5', 'Utilidade das sugestões e falhas de execução']
    ],
    [175, 134, 180]
  );
  d.texto('As duas medianas de tempo são calculadas sobre conjuntos diferentes de pedidos, por isso o tempo até a decisão pode ser maior do que o tempo até a ação. Como os incidentes foram simulados e havia uma pessoa acompanhando os testes, esses tempos indicam que a medição funciona, e não o desempenho esperado em uma equipe real.');
  d.quebra();

  // ---------- REFLEXÃO ----------
  d.h1('Reflexão Final');
  d.vazio();
  d.texto('O protótipo mostra que o ciclo completo é viável: da falha ao diagnóstico com fontes, da aprovação à ação e da ação ao indicador. Para um ambiente real, ele precisa crescer em cinco frentes.');
  d.tabela(
    ['Frente', 'Hoje', 'Evolução proposta'],
    [
      ['Infraestrutura', 'n8n local, com túnel temporário', 'Instância em servidor com HTTPS, domínio fixo, cópias de segurança e execução em fila'],
      ['Fontes de dados', '15 documentos e dados do n8n', 'Chamados, documentação interna, logs de aplicações e monitoramento de nuvem'],
      ['Agentes de IA', 'Um agente que investiga e recomenda', 'Agentes especializados em triagem, investigação e comunicação, com permissões mínimas'],
      ['Integrações', 'Telegram e API do n8n', 'Abertura de chamados, canais da equipe, escala de plantão e outras plataformas low-code por MCP'],
      ['Indicadores', 'Painel, resumo diário e avaliação semanal', 'Metas de serviço, alerta quando um indicador sai da meta e custo por área']
    ],
    [84, 140, 265]
  );
  d.h2('Monitoramento avançado');
  d.texto('O passo mais importante é deixar de só reagir. Com histórico suficiente, o sistema pode avisar antes da falha, por exemplo quando a duração de um workflow foge do padrão ou quando uma credencial está perto de vencer. Cada incidente resolvido também pode virar um novo postmortem, revisado por uma pessoa antes de entrar na base.');
  d.h2('Autonomia com critério');
  d.texto('A supervisão humana pode mudar de forma conforme a confiança aumenta. Ações reversíveis e de baixo risco, como repetir uma consulta que falhou por timeout, poderiam ser automáticas depois de um histórico consistente de aprovações. Ações com impacto maior continuariam dependendo de uma pessoa. O dado para essa decisão já existe: a proporção de sugestões aprovadas.');
  d.h2('Considerações finais');
  d.texto('O maior aprendizado foi que a inteligência da solução não está só no modelo. Ela está na combinação de uma base bem escrita, ferramentas com permissão limitada, regras testadas, uma pessoa no ponto certo e medição constante. O modelo pode ser trocado; essa estrutura dá confiança.');
  d.quebra();

  // ---------- REFERÊNCIAS ----------
  d.h1('Referências');
  d.vazio();
  [
    ['GOOGLE. Gemini API: Embeddings. Acesso em: 25 dez. 2026. Disponível em:', 'https://ai.google.dev/gemini-api/docs/embeddings'],
    ['MODEL CONTEXT PROTOCOL. Documentação oficial. Acesso em: 25 dez. 2026. Disponível em:', 'https://modelcontextprotocol.io/'],
    ['N8N. n8n Docs. Acesso em: 25 dez. 2026. Disponível em:', 'https://docs.n8n.io/'],
    ['OWASP. OWASP Top 10 for LLM Applications. Acesso em: 25 dez. 2026. Disponível em:', 'https://genai.owasp.org/llm-top-10/'],
    ['PGVECTOR. pgvector: open-source vector similarity search for Postgres. Acesso em: 25 dez. 2026. Disponível em:', 'https://github.com/pgvector/pgvector'],
    ['POSTGRESQL. PostgreSQL Documentation. Acesso em: 25 dez. 2026. Disponível em:', 'https://www.postgresql.org/docs/'],
    ['SUPABASE. AI & Vectors. Acesso em: 25 dez. 2026. Disponível em:', 'https://supabase.com/docs/guides/ai']
  ].forEach(function (r) { d.intro(r[0]); d.link(r[1]); d.vazio(); });
  d.quebra();

  // ---------- APÊNDICE ----------
  d.h1('Apêndice');
  d.vazio();
  d.intro('A documentação completa está disponível em:');
  d.link(URL_REPO);
  d.vazio();
  d.intro('Vídeo de Apresentação:');
  d.link(URL_VIDEO);
  d.vazio();
  d.intro('Screenshots:');
  d.intro('Disponíveis no repositório em');
  d.link(URL_PRINTS);
  d.vazio();
  d.intro('Como executar (resumo):');
  d.caixa([
    '# em scripts/, depois de preencher o arquivo .env',
    'npm install',
    'npm run n8n:install',
    '',
    '# n8n local com túnel HTTPS (deixe rodando)',
    'npm run n8n:start:tunel',
    '',
    '# credenciais, tabelas do Supabase e publicação dos 15 workflows',
    'npm run n8n:credenciais',
    'npm run n8n:sql',
    'npm run n8n:publicar',
    '',
    '# testes de ponta a ponta (pede aprovação no Telegram)',
    'npm run n8n:e2e-sentinela'
  ]);
  d.intro('Credenciais (apenas placeholders, nunca valores reais):');
  d.caixa([
    'N8N_API_KEY={{N8N_API_KEY}}',
    'GEMINI_API_KEY={{GEMINI_API_KEY}}',
    'SUPABASE_DB_URL={{SUPABASE_DB_URL}}',
    'TELEGRAM_BOT_TOKEN={{TELEGRAM_BOT_TOKEN}}',
    'TELEGRAM_CHAT_ID={{TELEGRAM_CHAT_ID}}',
    'SENTINELA_TOKEN={{SENTINELA_TOKEN}}',
    'SENTINELA_PAINEL_SENHA={{SENTINELA_PAINEL_SENHA}}'
  ]);
}
