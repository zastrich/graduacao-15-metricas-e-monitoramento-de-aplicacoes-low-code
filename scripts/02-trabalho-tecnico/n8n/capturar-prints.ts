/**
 * Prints das execuções para o README e as evidências (assets/prints/exec-*.png).
 *
 * Usa o navegador já logado aberto por `npx tsx 04-video-pitch/video/abrir-logins.mts`
 * (porta CDP 9222). Nunca faz login: se o n8n pedir login, para e avisa.
 * Só captura o canvas da execução (sem o painel de dados), para não expor cabeçalhos
 * nem tokens salvos nos dados de webhook.
 *
 * Uso:
 *   npm run n8n:capturar-prints                      # todas as execuções da lista PRINTS
 *   npm run n8n:capturar-prints -- s03-diagnostico   # só os nomes indicados
 *   npm run n8n:capturar-prints -- --telegram nome   # print só da conversa aberta no Telegram Web
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';

const RAIZ = path.resolve(import.meta.dirname, '../../..');
const PRINTS = path.join(RAIZ, 'assets/prints');
const N8N = 'http://localhost:5678';

/** nome do arquivo → [código do workflow no manifesto, id da execução, descrição]. */
export const PRINTS_EXEC: Record<string, [string, string, string]> = {
  's01-indexacao': ['S01', '723', 'Indexação da base de conhecimento (embeddings Gemini → pgvector)'],
  'demo-est-falha-credencial': ['DEMO-EST', '798', 'Falha de credencial simulada no DEMO-EST'],
  'f14a-incidente': ['F14-A', '799', 'Central de erros agrupando o incidente e acionando o diagnóstico'],
  's03-diagnostico': ['S03', '801', 'Diagnóstico proativo com o agente e pedido de ação'],
  's04ag-agente': ['S04-AG', '898', 'Núcleo do agente: Gemini, memória e ferramentas MCP'],
  's02-servidor-mcp': ['S02', '815', 'Servidor MCP ops-tools atendendo o agente'],
  's05-desativar-aprovado': ['S05', '813', 'Ação aprovada no Telegram: workflow desativado'],
  's05-reprocessar-aprovado': ['S05', '792', 'Ação aprovada no Telegram: execução reprocessada'],
  'demo-reprocessada': ['DEMO', '790', 'Execução do DEMO reprocessada com sucesso'],
  's04-bot-pergunta': ['S04', '515', 'Bot investigador respondendo uma pergunta no Telegram'],
  's06-resumo-diario': ['S06', '735', 'Resumo diário de métricas enviado ao Telegram'],
  's06col-tokens': ['S06-COL', '822', 'Coleta de tokens das execuções do agente'],
  's07-avaliacao': ['S07', '537', 'Rodada completa de avaliação de qualidade (15 perguntas)'],
};

function idsManifesto(): Record<string, string> {
  const m = JSON.parse(fs.readFileSync(path.join(RAIZ, 'n8n/workflows/manifesto.json'), 'utf8')) as Array<{ codigo: string; id: string }>;
  return Object.fromEntries(m.map((w) => [w.codigo, w.id]));
}

async function abaPorUrl(trecho: string): Promise<Page> {
  const b = await chromium.connectOverCDP('http://localhost:9222').catch(() => {
    throw new Error('Navegador não encontrado na porta 9222. Abra com: npx tsx 04-video-pitch/video/abrir-logins.mts');
  });
  const ctx = b.contexts()[0];
  const p = ctx.pages().find((x) => x.url().includes(trecho)) ?? (await ctx.newPage());
  await p.bringToFront();
  return p;
}

async function printExecucao(p: Page, ids: Record<string, string>, nome: string) {
  const [codigo, exec, desc] = PRINTS_EXEC[nome];
  const wf = ids[codigo];
  if (!wf) throw new Error(`workflow ${codigo} fora do manifesto`);
  await p.goto(`${N8N}/workflow/${wf}/executions/${exec}`, { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(2500);
  if (/signin|setup/.test(p.url())) throw new Error('O n8n pediu login. Faça o login na janela aberta e rode de novo.');
  // Na 2.x a pré-visualização é o próprio canvas (sem iframe).
  await p.waitForSelector(`[data-test-id="execution-preview-details-${exec}"]`, { timeout: 30000 });
  await p.waitForSelector(`[data-test-id="canvas-node"]`, { timeout: 30000 });
  await p.waitForTimeout(2000);
  // Fecha avisos flutuantes do n8n (ex.: "Production Checklist") que cobrem a lista.
  await p.evaluate(() => {
    for (const el of document.querySelectorAll<HTMLElement>('div')) {
      if (/^\s*Production Checklist/.test(el.innerText ?? '') && el.offsetWidth < 700 && el.offsetHeight < 700) {
        el.closest<HTMLElement>('[role="dialog"], .el-popover, [data-reka-popper-content-wrapper]')?.remove() ?? el.remove();
        break;
      }
    }
  });
  await p.click('[data-test-id="zoom-to-fit"]').catch(() => {});
  await p.waitForTimeout(1500);
  const arq = path.join(PRINTS, `exec-${nome}.png`);
  await p.screenshot({ path: arq });
  console.log(`✔ exec-${nome}.png  (${codigo} #${exec}) ${desc}`);
}

const args = process.argv.slice(2);
fs.mkdirSync(PRINTS, { recursive: true });
const it = args.indexOf('--telegram');
if (it >= 0) {
  const nome = args[it + 1];
  if (!nome) throw new Error('Uso: --telegram <nome>');
  const p = await abaPorUrl('web.telegram.org');
  await p.waitForTimeout(1500);
  // Só a coluna da conversa aberta: a lista de chats (conversas pessoais) fica fora do print.
  const coluna = p.locator('#MiddleColumn');
  if (!(await coluna.count())) throw new Error('Abra a conversa com o bot no Telegram Web antes do print.');
  await coluna.screenshot({ path: path.join(PRINTS, `telegram-${nome}.png`) });
  console.log(`✔ telegram-${nome}.png`);
} else {
  const nomes = args.length ? args : Object.keys(PRINTS_EXEC);
  const ids = idsManifesto();
  const p = await abaPorUrl('localhost:5678');
  await p.setViewportSize({ width: 1600, height: 900 });
  for (const n of nomes) {
    if (!PRINTS_EXEC[n]) { console.log(`✖ ${n}: nome desconhecido`); continue; }
    await printExecucao(p, ids, n).catch((e) => { console.log(`✖ ${n}: ${(e as Error).message}`); if (/login/.test(String(e))) process.exit(1); });
  }
}
process.exit(0);
