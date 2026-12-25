// [F14-A] Central de erros › Juntar dados do alerta
// ---- regras/classificar-erro.ts (gerado de TypeScript; não editar aqui) ----
const PADROES_SEGREDO = [
    [/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer ***'],
    [/(api[_-]?key|token|apikey|access_token|secret|password|senha)(["'=:\s]+)([^\s"'&,]+)/gi, '$1$2***'],
    [/AIza[0-9A-Za-z_\-]{20,}/g, 'AIza***'],
    [/gsk_[0-9A-Za-z]{20,}/g, 'gsk_***'],
    [/(ghp|github_pat)_[0-9A-Za-z_]{20,}/g, '$1_***'],
    [/sk-[0-9A-Za-z\-_]{16,}/g, 'sk-***'],
    [/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g, '<email>'],
    [/postgres(ql)?:\/\/[^\s"']+/gi, 'postgres://***'],
    [/https:\/\/discord(app)?\.com\/api\/webhooks\/[^\s"']+/gi, 'https://discord.com/api/webhooks/***'],
    [/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '<cpf>'],
];
function redigir(texto) {
    let t = String(texto ?? '');
    for (const [re, sub] of PADROES_SEGREDO)
        t = t.replace(re, sub);
    return t.slice(0, 1500);
}
function classificar(mensagem) {
    const m = mensagem.toLowerCase();
    if (/\b(401|403)\b|unauthori[sz]ed|forbidden|invalid (api )?key|credential|permission|invalid_grant|token (has )?expired|api key not valid/.test(m))
        return { causa: 'credencial', severidade: 'alta' };
    if (/\b402\b|payment required|billing|insufficient (balance|funds)|quota exceeded for (the )?billing/.test(m))
        return { causa: 'saldo', severidade: 'alta' };
    if (/\b429\b|rate.?limit|too many requests|resource.?exhausted|quota/.test(m))
        return { causa: 'limite', severidade: 'baixa' };
    if (/timeout|timed out|etimedout|esockettimedout/.test(m))
        return { causa: 'timeout', severidade: 'media' };
    if (/econnrefused|enotfound|econnreset|\b50[0-4]\b|service unavailable|bad gateway|overloaded|socket hang up/.test(m))
        return { causa: 'indisponibilidade', severidade: 'media' };
    if (/validation|invalid|required|missing|cannot read prop|undefined|json|parse|schema|expected/.test(m))
        return { causa: 'dados', severidade: 'media' };
    return { causa: 'outro', severidade: 'media' };
}
function normalizarErro(entrada) {
    const wf = entrada?.workflow ?? {};
    const ex = entrada?.execution ?? {};
    const gatilho = entrada?.trigger ?? {};
    const erroBruto = ex.error ?? gatilho.error ?? {};
    const mensagemBruta = [erroBruto.message, erroBruto.description].filter(Boolean).join(' · ') || 'Erro sem mensagem';
    const mensagem = redigir(mensagemBruta);
    const no = String(ex.lastNodeExecuted ?? erroBruto?.node?.name ?? 'desconhecido');
    const { causa, severidade } = classificar(mensagemBruta);
    return {
        workflow: String(wf.name ?? 'desconhecido'),
        workflow_id: String(wf.id ?? ''),
        no,
        mensagem,
        execution_id: String(ex.id ?? ''),
        url_execucao: String(ex.url ?? ''),
        modo: String(ex.mode ?? (gatilho.mode ? 'trigger' : '')),
        causa,
        severidade,
        base_assinatura: `${wf.name ?? ''}|${no}|${causa}|${mensagem.replace(/\d+/g, '#').slice(0, 200)}`,
    };
}
function textoAlerta(e, formato) {
    const icone = e.severidade === 'alta' ? '🔴' : e.severidade === 'media' ? '🟠' : '🟡';
    if (formato === 'telegram') {
        return [
            `${icone} <b>Falha em automação</b> (${e.severidade})`,
            `<b>Workflow:</b> ${escaparHtml(e.workflow)}`,
            `<b>Nó:</b> ${escaparHtml(e.no)}`,
            `<b>Causa:</b> ${e.causa}`,
            `<b>Mensagem:</b> ${escaparHtml(e.mensagem.slice(0, 500))}`,
            e.ocorrencias && e.ocorrencias > 1 ? `<b>Ocorrências:</b> ${e.ocorrencias}` : '',
            e.url_execucao ? `<a href="${e.url_execucao}">Abrir execução</a>` : '',
        ]
            .filter(Boolean)
            .join('\n');
    }
    return [
        `${icone} **Falha em automação** (${e.severidade})`,
        `**Workflow:** ${e.workflow}`,
        `**Nó:** ${e.no}`,
        `**Causa:** ${e.causa}`,
        `**Mensagem:** ${e.mensagem.slice(0, 500)}`,
        e.ocorrencias && e.ocorrencias > 1 ? `**Ocorrências:** ${e.ocorrencias}` : '',
        e.url_execucao ? `Execução: ${e.url_execucao}` : '',
    ]
        .filter(Boolean)
        .join('\n');
}
function escaparHtml(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ---- regras/ops-ferramentas.ts (gerado de TypeScript; não editar aqui) ----
const SIGLAS_PERMITIDAS = ['F01', 'F06', 'F07', 'F07-SLA', 'AV-1', 'AV-1R', 'AV-2', 'AV-3', 'AV-4', 'DEMO', 'DEMO-EST'];
const LIMITES = { horasPadrao: 24, horasMax: 168, limitePadrao: 20, limiteMax: 50 };
function siglaDe(nome) {
    const m = String(nome ?? '').match(/^\[([A-Za-z0-9-]+)\]/);
    return m ? m[1].toUpperCase() : '';
}
function inteiro(valor, padrao, min, max) {
    const n = Number(valor);
    if (valor === null || valor === undefined || valor === '' || !Number.isFinite(n))
        return padrao;
    return Math.min(max, Math.max(min, Math.round(n)));
}
const texto = (v) => (v === null || v === undefined ? '' : String(v).trim());
function resolverWorkflow(workflows, termo) {
    const t = texto(termo);
    if (!t)
        return null;
    const tl = t.toLowerCase();
    return (workflows.find((w) => w.id === t) ??
        workflows.find((w) => siglaDe(w.name) === t.toUpperCase().replace(/^\[|\]$/g, '')) ??
        workflows.find((w) => w.name.toLowerCase() === tl) ??
        workflows.find((w) => w.name.toLowerCase().includes(tl)) ??
        null);
}
function duracaoMs(e) {
    const a = Date.parse(String(e.startedAt ?? ''));
    const b = Date.parse(String(e.stoppedAt ?? ''));
    return Number.isFinite(a) && Number.isFinite(b) && b >= a ? b - a : null;
}
function percentil(valores, p) {
    if (!valores.length)
        return null;
    const v = [...valores].sort((x, y) => x - y);
    return v[Math.min(v.length - 1, Math.max(0, Math.ceil((p / 100) * v.length) - 1))];
}
function filtrar(execs, wf, horas, agora) {
    const desde = agora - horas * 3600_000;
    return execs.filter((e) => (!wf || e.workflowId === wf.id) && Date.parse(String(e.startedAt ?? '')) >= desde);
}
function erroDeFiltro(termo, wf) {
    return texto(termo) && !wf ? `Workflow "${texto(termo)}" não encontrado. Use a sigla (ex.: F07) ou parte do nome.` : null;
}
function listarExecucoes(execs, workflows, args, agora) {
    const wf = resolverWorkflow(workflows, args.workflow);
    const erro = erroDeFiltro(args.workflow, wf);
    if (erro)
        return { erro };
    const horas = inteiro(args.horas, LIMITES.horasPadrao, 1, LIMITES.horasMax);
    const limite = inteiro(args.limite, LIMITES.limitePadrao, 1, LIMITES.limiteMax);
    const status = texto(args.status).toLowerCase();
    const nomes = new Map(workflows.map((w) => [w.id, w.name]));
    const lista = filtrar(execs, wf, horas, agora)
        .filter((e) => !status || e.status === status)
        .sort((a, b) => Date.parse(String(b.startedAt)) - Date.parse(String(a.startedAt)));
    return {
        periodo_horas: horas,
        filtro: { workflow: wf?.name ?? 'todos', status: status || 'todos' },
        total: lista.length,
        execucoes: lista.slice(0, limite).map((e) => ({
            execution_id: String(e.id),
            workflow: nomes.get(e.workflowId) ?? e.workflowId,
            status: e.status,
            inicio: e.startedAt ?? null,
            duracao_ms: duracaoMs(e),
            modo: e.mode ?? null,
            reprocessamento_de: e.retryOf ?? null,
        })),
    };
}
function metricasWorkflow(execs, workflows, args, agora) {
    const wf = resolverWorkflow(workflows, args.workflow);
    const erro = erroDeFiltro(args.workflow, wf);
    if (erro)
        return { erro };
    const horas = inteiro(args.horas, LIMITES.horasPadrao, 1, LIMITES.horasMax);
    const grupos = new Map();
    for (const e of filtrar(execs, wf, horas, agora)) {
        if (!grupos.has(e.workflowId))
            grupos.set(e.workflowId, []);
        grupos.get(e.workflowId).push(e);
    }
    const nomes = new Map(workflows.map((w) => [w.id, w.name]));
    const porWorkflow = [...grupos.entries()].map(([id, lista]) => {
        const fim = lista.filter((e) => e.status === 'success' || e.status === 'error' || e.status === 'crashed');
        const sucesso = lista.filter((e) => e.status === 'success').length;
        const falhas = lista.filter((e) => e.status === 'error' || e.status === 'crashed');
        const duracoes = fim.map(duracaoMs).filter((d) => d !== null);
        const ultimaFalha = falhas.sort((a, b) => Date.parse(String(b.startedAt)) - Date.parse(String(a.startedAt)))[0];
        return {
            workflow: nomes.get(id) ?? id,
            execucoes: lista.length,
            sucesso,
            erro: falhas.length,
            em_andamento_ou_espera: lista.length - fim.length,
            taxa_sucesso: fim.length ? Math.round((sucesso / fim.length) * 1000) / 10 : null,
            duracao_p50_ms: percentil(duracoes, 50),
            duracao_p95_ms: percentil(duracoes, 95),
            ultima_falha: ultimaFalha ? { execution_id: String(ultimaFalha.id), inicio: ultimaFalha.startedAt ?? null } : null,
        };
    });
    porWorkflow.sort((a, b) => b.erro - a.erro || b.execucoes - a.execucoes);
    const total = porWorkflow.reduce((s, w) => s + w.execucoes, 0);
    const erros = porWorkflow.reduce((s, w) => s + w.erro, 0);
    const sucessos = porWorkflow.reduce((s, w) => s + w.sucesso, 0);
    return {
        periodo_horas: horas,
        filtro: { workflow: wf?.name ?? 'todos' },
        total_execucoes: total,
        total_erros: erros,
        taxa_sucesso_geral: sucessos + erros ? Math.round((sucessos / (sucessos + erros)) * 1000) / 10 : null,
        por_workflow: porWorkflow,
    };
}
function resumirExecucao(x) {
    if (!x || !x.id)
        return { erro: 'Execução não encontrada.' };
    const rd = x.data?.resultData ?? {};
    const nos = Object.entries(rd.runData ?? {}).map(([no, runs]) => {
        const ultimo = runs[runs.length - 1] ?? {};
        const saida = ultimo.data?.main?.[0];
        return {
            no,
            status: ultimo.executionStatus ?? (ultimo.error ? 'error' : 'success'),
            duracao_ms: ultimo.executionTime ?? null,
            itens_saida: Array.isArray(saida) ? saida.length : null,
            execucoes_do_no: runs.length,
            erro: ultimo.error ? redigir([ultimo.error.message, ultimo.error.description].filter(Boolean).join(' · ')) : undefined,
        };
    });
    const erroBruto = rd.error ? [rd.error.message, rd.error.description].filter(Boolean).join(' · ') : '';
    const noErro = rd.error?.node?.name ?? nos.find((n) => n.status === 'error')?.no ?? null;
    return {
        execution_id: String(x.id),
        workflow: x.workflowData?.name ?? x.workflowId,
        workflow_id: x.workflowId,
        status: x.status,
        modo: x.mode ?? null,
        inicio: x.startedAt ?? null,
        fim: x.stoppedAt ?? null,
        duracao_ms: duracaoMs(x),
        reprocessamento_de: x.retryOf ?? null,
        ultimo_no: rd.lastNodeExecuted ?? null,
        erro: erroBruto ? { no: noErro, mensagem: redigir(erroBruto), ...classificar(erroBruto) } : null,
        nos,
    };
}
function formatarIncidentes(linhas, args) {
    const lista = linhas.filter((l) => l && l.id !== undefined && l.id !== null);
    return {
        filtro: { texto: texto(args.texto) || null, causa: texto(args.causa) || null, workflow: texto(args.workflow) || null, dias: inteiro(args.dias, 30, 1, 365) },
        total: lista.length,
        incidentes: lista.map((l) => ({
            incidente_id: String(l.id),
            workflow: l.workflow,
            no: l.no,
            causa: l.causa,
            severidade: l.severidade,
            mensagem: redigir(String(l.mensagem ?? '')).slice(0, 300),
            ocorrencias: Number(l.ocorrencias ?? 1),
            primeira_em: l.primeira_em ?? l.criado_em ?? null,
            ultima_em: l.ultima_em ?? null,
            ultima_execucao_id: l.ultima_execucao_id ?? null,
        })),
    };
}
function checarAlvo(wf, termo) {
    if (!wf)
        return `Workflow "${termo}" não encontrado.`;
    const sigla = siglaDe(wf.name);
    if (!SIGLAS_PERMITIDAS.includes(sigla))
        return `Ação não permitida em "${wf.name}": só os workflows monitorados (${SIGLAS_PERMITIDAS.join(', ')}) podem ser reprocessados ou desativados.`;
    return null;
}
function checarMotivo(motivo) {
    return texto(motivo).length < 10 ? 'Informe o motivo do pedido (mínimo 10 caracteres), citando a evidência.' : null;
}
function validarReprocessamento(exec, workflows, args) {
    if (!exec || !exec.id)
        return { ok: false, recusa: `Execução "${texto(args.execution_id)}" não encontrada.` };
    const wf = workflows.find((w) => w.id === exec.workflowId) ?? { id: exec.workflowId, name: exec.workflowData?.name ?? '' };
    const alvo = checarAlvo(wf, exec.workflowId);
    if (alvo)
        return { ok: false, recusa: alvo };
    if (exec.status !== 'error' && exec.status !== 'crashed')
        return { ok: false, recusa: `A execução ${exec.id} terminou com status "${exec.status}"; só execuções com erro podem ser reprocessadas.` };
    if (exec.retrySuccessId)
        return { ok: false, recusa: `A execução ${exec.id} já foi reprocessada com sucesso (execução ${exec.retrySuccessId}).` };
    const motivo = checarMotivo(args.motivo);
    if (motivo)
        return { ok: false, recusa: motivo };
    return {
        ok: true,
        pedido: {
            acao: 'reprocessar_execucao',
            alvo_workflow_id: wf.id,
            alvo_workflow: wf.name,
            alvo_execucao_id: String(exec.id),
            motivo: redigir(texto(args.motivo)).slice(0, 500),
            incidente_id: texto(args.incidente_id) || null,
        },
    };
}
function validarDesativacao(workflows, args) {
    const termo = texto(args.workflow);
    const wf = resolverWorkflow(workflows, termo);
    const alvo = checarAlvo(wf, termo);
    if (alvo)
        return { ok: false, recusa: alvo };
    if (wf.active === false)
        return { ok: false, recusa: `O workflow "${wf.name}" já está desativado.` };
    const motivo = checarMotivo(args.motivo);
    if (motivo)
        return { ok: false, recusa: motivo };
    return {
        ok: true,
        pedido: {
            acao: 'desativar_workflow',
            alvo_workflow_id: wf.id,
            alvo_workflow: wf.name,
            alvo_execucao_id: null,
            motivo: redigir(texto(args.motivo)).slice(0, 500),
            incidente_id: texto(args.incidente_id) || null,
        },
    };
}
function consolidarStatus(checagens) {
    const fora = checagens.filter((c) => !c.ok).map((c) => c.servico);
    return {
        todos_ok: fora.length === 0,
        fora_do_ar: fora,
        servicos: checagens.map((c) => ({ ...c, detalhe: c.detalhe ? redigir(c.detalhe).slice(0, 200) : undefined })),
    };
}

// ---- regras/aprovacao.ts (gerado de TypeScript; não editar aqui) ----
const ESPERA_APROVACAO_HORAS = 4;
function escaparMarkdown(t) {
    return String(t ?? '').replace(/([_*`\[])/g, '\\$1');
}
const NOME_ACAO = { reprocessar_execucao: 'Reprocessar execução', desativar_workflow: 'Desativar workflow' };
function textoAprovacao(p) {
    const alvo = p.acao === 'reprocessar_execucao' ? `${p.alvo_workflow} · execução ${p.alvo_execucao_id}` : p.alvo_workflow;
    const linhas = [
        `🛂 *Aprovação necessária · pedido #${escaparMarkdown(p.id)}*`,
        `*Ação:* ${escaparMarkdown(NOME_ACAO[p.acao] ?? p.acao)}`,
        `*Alvo:* ${escaparMarkdown(alvo)}`,
        `*Motivo:* ${escaparMarkdown(redigir(String(p.motivo ?? '')).slice(0, 500))}`,
        `*Solicitante:* ${escaparMarkdown(p.solicitante ?? 'agente')}${p.incidente_id ? ` · incidente #${escaparMarkdown(p.incidente_id)}` : ''}`,
        '',
        `Nada foi executado. Expira em ${ESPERA_APROVACAO_HORAS} h sem resposta.`,
    ];
    return linhas.join('\n');
}
function decisaoDe(saida) {
    const d = saida?.data ?? {};
    const r = d.responder ?? {};
    const aprovador = r.username ? `@${r.username}` : r.firstName || r.first_name || (r.id != null ? String(r.id) : null);
    if (d.approved === true)
        return { status: 'aprovada', aprovador: aprovador ?? 'link' };
    if (d.approved === false)
        return { status: 'recusada', aprovador: aprovador ?? 'link' };
    return { status: 'expirada', aprovador: null };
}
function revalidar(p, workflowAtual, execucao) {
    const sigla = siglaDe(workflowAtual?.name ?? p.alvo_workflow);
    if (!SIGLAS_PERMITIDAS.includes(sigla))
        return { ok: false, motivo: `Workflow "${p.alvo_workflow}" fora da lista permitida.` };
    if (p.acao === 'desativar_workflow') {
        if (!workflowAtual)
            return { ok: false, motivo: 'Workflow não encontrado.' };
        if (workflowAtual.active === false)
            return { ok: false, motivo: 'O workflow já estava desativado.' };
        return { ok: true };
    }
    if (p.acao === 'reprocessar_execucao') {
        if (!execucao?.id)
            return { ok: false, motivo: `Execução ${p.alvo_execucao_id} não encontrada.` };
        if (String(execucao.workflowId) !== String(p.alvo_workflow_id))
            return { ok: false, motivo: 'A execução não pertence ao workflow do pedido.' };
        if (execucao.status !== 'error' && execucao.status !== 'crashed')
            return { ok: false, motivo: `A execução terminou com status "${execucao.status}".` };
        if (execucao.retrySuccessId)
            return { ok: false, motivo: `Já reprocessada com sucesso (execução ${execucao.retrySuccessId}).` };
        return { ok: true };
    }
    return { ok: false, motivo: `Ação desconhecida: ${p.acao}.` };
}
function resultadoDesativacao(resp) {
    if (resp?.statusCode === 200 && resp.body?.active === false)
        return { status: 'executada', resultado: 'Workflow desativado.' };
    return { status: 'falhou', resultado: `Falha ao desativar (HTTP ${resp?.statusCode ?? '?'}): ${redigir(JSON.stringify(resp?.body ?? resp?.error ?? '')).slice(0, 300)}` };
}
function resultadoReprocessamento(respRetry, nova) {
    if (respRetry?.statusCode !== 200 || !respRetry.body?.id)
        return { status: 'falhou', resultado: `Falha ao reprocessar (HTTP ${respRetry?.statusCode ?? '?'}): ${redigir(JSON.stringify(respRetry?.body ?? '')).slice(0, 300)}`, execucao_nova: null };
    const id = String(respRetry.body.id);
    const st = nova?.status ?? respRetry.body.status ?? 'desconhecido';
    if (st === 'success')
        return { status: 'executada', resultado: `Reprocessada com sucesso: execução ${id}.`, execucao_nova: id };
    if (st === 'running' || st === 'waiting' || st === 'new')
        return { status: 'executada', resultado: `Reprocessamento iniciado: execução ${id} (status ${st}).`, execucao_nova: id };
    return { status: 'falhou', resultado: `O reprocessamento rodou, mas a execução ${id} terminou com status "${st}". A causa ainda não foi resolvida.`, execucao_nova: id };
}
function textoResultado(p, status, resultado, aprovador) {
    const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const icone = { executada: '✅', falhou: '⚠️', recusada: '❌', expirada: '⌛' };
    const rotulo = { executada: 'executado', falhou: 'falhou', recusada: 'recusado', expirada: 'expirou sem resposta' };
    return `${icone[status] ?? '•'} <b>Pedido #${esc(p.id)}</b> ${rotulo[status] ?? esc(status)} · ${esc(NOME_ACAO[p.acao] ?? p.acao)} em ${esc(p.alvo_workflow)}${aprovador ? `\n<b>Decisão:</b> ${esc(aprovador)}` : ''}\n${esc(resultado)}`;
}
const LIMIAR_RECORRENCIA = 3;
function deveDiagnosticar(workflow, deveAlertar, incidenteId, ocorrencias) {
    if (incidenteId === null || incidenteId === undefined || incidenteId === '')
        return false;
    if (deveAlertar === false && Number(ocorrencias) !== LIMIAR_RECORRENCIA)
        return false;
    return !/^\[(S\d{2}(-[A-Z]+)?|SUB|F14-?[AB]?|SPIKE)\]/i.test(String(workflow ?? ''));
}

// ---- entrada ----

const e = $('Assinatura do erro').first().json;
const r = $input.first().json;
const dados = { ...e, ocorrencias: Number(r.ocorrencias || 1), incidente_id: r.id, deve_alertar: r.deve_alertar !== false };
const diagnosticar = deveDiagnosticar(dados.workflow, dados.deve_alertar, dados.incidente_id, dados.ocorrencias);
return [{ json: { ...dados, diagnosticar, texto_telegram: textoAlerta(dados, 'telegram'), texto_discord: textoAlerta(dados, 'discord') } }];
