/**
 * Grava as cenas do pitch do Sentinela no navegador já logado (abrir-logins.mts, porta CDP 9222).
 * Cada clipe só grava o trecho útil: carregamentos e esperas ficam fora de clip().
 * Execuções: só o canvas (o painel de dados guarda o Bearer). Telegram: a lista de chats fica oculta.
 * Uso: npx tsx 04-video-pitch/video/gravar.mts <clipe...>   (sem argumentos: todos)
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Page } from "playwright-core";
import { conectar, aba, clip, css, N8N, DIR, fixarJanela } from "./lib.mts";
import { lerEnv } from "../../02-trabalho-tecnico/n8n/lib/env.ts";

const RAIZ = path.resolve(DIR, "..", "..", "..");
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const ids = Object.fromEntries((JSON.parse(fs.readFileSync(path.join(RAIZ, "n8n/workflows/manifesto.json"), "utf8")) as { codigo: string; id: string }[]).map((w) => [w.codigo, w.id]));
const b = await conectar();
const ctx = b.contexts()[0];
console.log("janela", await fixarJanela(b));

/** Execuções do incidente mostrado na demonstração. */
const DEMO = JSON.parse(fs.readFileSync(path.join(DIR, "cenas.json"), "utf8")) as Record<string, string>;

async function slide(nome: string, seg: number) {
  const p = await ctx.newPage();
  await p.goto(pathToFileURL(path.join(DIR, "slides", `${nome}.html`)).href);
  await sleep(800);
  await clip(p, `${nome}-slide`, async () => { await p.evaluate(() => (window as any).iniciar()); await sleep(seg * 1000); });
  await p.close();
}

const limites = (p: Page) => p.evaluate(() => {
  const ns = [...document.querySelectorAll(".vue-flow__node")].map((n) => n.getBoundingClientRect()).filter((r) => r.width > 0);
  const area = document.querySelector('[data-test-id="canvas"]')!.getBoundingClientRect();
  return { esq: Math.min(...ns.map((r) => r.left)), dir: Math.max(...ns.map((r) => r.right)), topo: Math.min(...ns.map((r) => r.top)), base: Math.max(...ns.map((r) => r.bottom)), no: Math.min(...ns.map((r) => r.height)), ax: area.left, aw: area.width, ay: area.top, ah: area.height };
});

/** Canvas em tela cheia, com zoom legível; se não couber, percorre da esquerda para a direita. */
async function canvas(rota: string, nome: string, seg: number) {
  const p = aba(b, "localhost:5678");
  await p.bringToFront();
  await p.goto(`${N8N}/workflow/${rota}`, { waitUntil: "domcontentloaded" });
  if (/signin/.test(p.url())) throw new Error("n8n pediu login: entre na janela aberta");
  await p.waitForSelector('[data-test-id="canvas-node"]', { timeout: 30000 });
  await css(p, `[data-test-id="executions-sidebar"],[data-test-id="canvas-minimap"]{display:none!important}`);
  await sleep(2500);
  await p.evaluate(() => { for (const el of document.querySelectorAll<HTMLElement>('[role="dialog"],[data-reka-popper-content-wrapper]')) if (/Production Checklist/.test(el.innerText)) el.remove(); });
  await p.click('[data-test-id="zoom-to-fit"]').catch(() => {});
  await sleep(900);
  let l = await limites(p);
  for (let i = 0; i < 12 && l.no < 62; i++) { await p.click('[data-test-id="zoom-in-button"]'); await sleep(350); l = await limites(p); }
  await p.mouse.move(l.ax + l.aw / 2, l.ay + l.ah * 0.85);
  await p.mouse.wheel(0, (l.topo + l.base) / 2 - (l.ay + l.ah / 2)); await sleep(300);
  const larg = l.dir - l.esq, cabe = larg < l.aw - 80;
  await p.mouse.wheel(cabe ? (l.esq + l.dir) / 2 - (l.ax + l.aw / 2) : l.esq - l.ax - 60, 0);
  await sleep(900);
  const total = cabe ? 0 : larg - l.aw + 160;
  await clip(p, nome, async () => {
    await sleep(900);
    const fim = Date.now() + (seg - 1.8) * 1000; let feito = 0; const ini = Date.now();
    while (Date.now() < fim) { const alvo = total * (Date.now() - ini) / (fim - ini); if (total) await p.mouse.wheel(alvo - feito, 0); feito = alvo; await sleep(33); }
    await sleep(900);
  });
}
const exec = (cod: string, id: string, nome: string, seg: number) => canvas(`${ids[cod]}/executions/${id}`, nome, seg);

/** Telegram: deixa a mensagem que contém `texto` visível e grava só a conversa com o bot. */
async function telegram(texto: string, nome: string, seg: number, alinhar: "start" | "center" | "end" = "center") {
  const p = aba(b, "web.telegram.org");
  await p.bringToFront();
  if (!(await p.locator("#MiddleColumn").count())) throw new Error("abra a conversa com o bot no Telegram Web");
  await p.reload({ waitUntil: "domcontentloaded" }); // descarta estilos de uma gravação anterior
  await p.waitForSelector("#MiddleColumn .Message", { timeout: 30000 });
  await css(p, `#LeftColumn{display:none!important} #MiddleColumn .Message .text-content{font-size:21px!important;line-height:1.4!important} #MiddleColumn .Message{scroll-margin:95px 0!important}`);
  await sleep(1200);
  const msg = p.locator("#MiddleColumn .Message").filter({ hasText: texto }).last();
  await p.mouse.move(800, 450);
  // Vai ao fim da conversa (o Telegram carrega aos poucos) e só então procura para cima.
  for (let i = 0, ult = ""; i < 20; i++) {
    await p.mouse.wheel(0, 6000); await sleep(450);
    const id = (await p.locator("#MiddleColumn .Message").last().getAttribute("id")) ?? "";
    if (id === ult && i > 3) break;
    ult = id;
  }
  for (let i = 0; i < 25 && !(await msg.count()); i++) { await p.mouse.wheel(0, -600); await sleep(400); }
  if (!(await msg.count())) throw new Error(`mensagem não encontrada: ${texto}`);
  await msg.evaluate((e, a) => e.scrollIntoView({ block: a as ScrollLogicalPosition }), alinhar);
  await sleep(1800);
  await clip(p, nome, () => sleep(seg * 1000));
}

async function painel(nome: string, seg: number) {
  const senha = lerEnv(path.join(RAIZ, "scripts", ".env")).SENTINELA_PAINEL_SENHA;
  const p = await ctx.newPage();
  await p.setExtraHTTPHeaders({ authorization: "Basic " + Buffer.from(`sentinela:${senha}`).toString("base64") });
  await p.route(/jsdelivr|cdnjs/, (r) => { const h = { ...r.request().headers() }; delete h.authorization; return r.continue({ headers: h }); });
  await p.goto(`${N8N}/webhook/sentinela/painel`, { waitUntil: "networkidle" });
  await css(p, `body{zoom:1.15}`);
  await sleep(2000);
  await clip(p, nome, async () => {
    const parada = 3500; await sleep(parada);
    const px = await p.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    const ini = Date.now(), dur = seg * 1000 - parada - 1500;
    while (Date.now() - ini < dur) { await p.evaluate((y) => scrollTo(0, y), (px * (Date.now() - ini)) / dur); await sleep(33); }
    await sleep(1500);
  });
  await p.close();
}

async function lista(nome: string, seg: number) {
  const p = aba(b, "localhost:5678");
  await p.bringToFront();
  await p.goto(`${N8N}/home/workflows`, { waitUntil: "domcontentloaded" });
  await p.getByText("[S0", { exact: false }).first().waitFor({ timeout: 30000 });
  // Só os workflows do Sentinela (a instância também guarda os do trabalho anterior).
  await p.locator('[data-test-id="resources-list-search"] input, input[data-test-id="resources-list-search"]').first().fill("[S0");
  await sleep(3000);
  await p.mouse.move(900, 600);
  await clip(p, nome, async () => { await sleep(1500); for (let i = 0; i < 60; i++) { await p.mouse.wheel(0, 9); await sleep(50); } await sleep(seg * 1000 - 5000); });
}

const CENAS: Record<string, () => Promise<void>> = {
  "01-slide": () => slide("01", 21.4),
  "02-slide": () => slide("02", 23.4),
  "03a-s01": () => exec("S01", DEMO.s01, "03a-s01", 20),
  "04a-s02": () => canvas(ids.S02, "04a-s02", 10),
  "04b-agente": () => exec("S04-AG", DEMO.agente, "04b-agente", 10),
  "05a-falha": () => exec("DEMO-EST", DEMO.falha, "05a-falha", 7),
  "05b-f14a": () => exec("F14-A", DEMO.f14a, "05b-f14a", 8),
  "05c-s03": () => exec("S03", DEMO.s03, "05c-s03", 8),
  "06a-diagnostico": () => telegram(`Diagnóstico do incidente #${DEMO.incidente}`, "06a-diagnostico", 11, "start"),
  "06b-aprovacao": () => telegram(`Aprovação necessária · pedido #${DEMO.pedido}`, "06b-aprovacao", 5),
  "06c-s05": () => exec("S05", DEMO.s05, "06c-s05", 5),
  "06d-resultado": () => telegram(`Pedido #${DEMO.pedido} executado`, "06d-resultado", 4, "end"),
  "07-slide": () => slide("07", 17),
  "08a-painel": () => painel("08a-painel", 15),
  "08b-s07": () => exec("S07", DEMO.s07, "08b-s07", 9),
  "09a-lista": () => lista("09a-lista", 8),
  "09-slide": () => slide("09", 15),
};
const pedidas = process.argv.slice(2);
for (const c of pedidas.length ? pedidas : Object.keys(CENAS)) {
  try { await CENAS[c](); console.log("✔", c); } catch (e) { console.log("✖", c, (e as Error).message.split("\n")[0]); process.exitCode = 1; }
}
process.exit();
