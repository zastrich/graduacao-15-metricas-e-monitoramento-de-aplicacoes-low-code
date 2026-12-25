/**
 * Publica o Trabalho Teórico: cola populate-doc.gs no Apps Script, roda gerarTrabalho(), insere o
 * sumário pelo menu do Docs e baixa o PDF (e o .docx, para conferência) já exportados do documento.
 *
 * Pré-requisito: `npx tsx 04-video-pitch/video/abrir-logins.mts` com a conta Google logada.
 * Uso:  npx tsx 03-trabalho-teorico/publicar-teorico.mts [script] [sumario] [formatar] [baixar]   (sem nada: as quatro, em ordem)
 * Na primeira vez de um projeto, o Google pede autorização: conceda na janela e rode de novo.
 * Os IDs do projeto, da pasta e do documento ficam em .teorico.json (fora do Git).
 */
import fs from "node:fs";
import path from "node:path";
import type { Page } from "playwright-core";
import { conectar } from "../04-video-pitch/video/lib.mts";

const AQUI = import.meta.dirname;
const ESTADO = path.join(AQUI, ".teorico.json");
const SAIDA = path.join(AQUI, "..", "04-video-pitch", "video", "saida");
const GS = fs.readFileSync(path.join(AQUI, "populate-doc.gs"), "utf8");
const DISCIPLINA = GS.match(/var DISCIPLINA = '(.+)';/)![1];
const PDF = path.join(AQUI, "..", "..", "assets", "trabalho", `${DISCIPLINA} - Trabalho Teórico.pdf`);
type Estado = { disciplina: string; projeto?: string; pasta?: string; doc?: string };
let est: Estado = fs.existsSync(ESTADO) ? JSON.parse(fs.readFileSync(ESTADO, "utf8")) : { disciplina: DISCIPLINA };
if (est.disciplina !== DISCIPLINA) est = { disciplina: DISCIPLINA }; // trabalho novo, projeto novo
const salvar = () => fs.writeFileSync(ESTADO, JSON.stringify(est, null, 2));
const etapas = process.argv.slice(2).length ? process.argv.slice(2) : ["script", "sumario", "formatar", "baixar"];

const b = await conectar();
const ctx = b.contexts()[0];

async function rodarScript(funcao: "gerarTrabalho" | "formatarSumario") {
  const p = await ctx.newPage();
  await p.goto(est.projeto ? `https://script.google.com/home/projects/${est.projeto}/edit` : "https://script.google.com/create", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => (window as any).monaco?.editor?.getModels().length > 0, null, { timeout: 60000 });
  await p.waitForTimeout(3000);
  est.projeto = p.url().match(/projects\/([\w-]+)/)?.[1];
  salvar();
  await p.evaluate((c) => (window as any).monaco.editor.getModels()[0].setValue(c), GS);
  await p.locator(".monaco-editor").first().click();
  await p.keyboard.press("Control+S");
  await p.waitForTimeout(5000);
  const seletor = p.locator("button", { hasText: /^(gerarTrabalho|formatarSumario)$/ }).first();
  if ((await seletor.innerText()).trim() !== funcao) {
    await seletor.click();
    await p.getByRole("menuitemradio", { name: funcao }).click();
    await p.waitForTimeout(800);
  }
  await p.getByRole("button", { name: /Executar/ }).first().click();
  for (let i = 0; i < 45; i++) {
    await p.waitForTimeout(2000);
    const t = await p.evaluate(() => document.body.innerText);
    const r = t.match(/RESULTADO (\{.*?\})/);
    if (r) { Object.assign(est, JSON.parse(r[1])); salvar(); console.log(`${funcao}:`, r[1]); await p.close(); return; }
    if (/Autorização (necessária|obrigatória)|Authorization required/i.test(t)) { throw new Error("AUTORIZAÇÃO NECESSÁRIA: conceda o acesso na janela do Google e rode de novo."); }
    if (/\bErro\b.*\n?.*(Exception|Error)/.test(t)) throw new Error("erro no Apps Script: " + t.split("Registro de execução").pop()!.slice(0, 600));
  }
  await p.screenshot({ path: path.join(SAIDA, "teorico-script.png") });
  throw new Error("sem resultado em 90 s; veja saida/teorico-script.png");
}

const exportar = async (formato: "pdf" | "docx") => {
  const r = await ctx.request.get(`https://docs.google.com/document/d/${est.doc}/export?format=${formato}`);
  if (!r.ok()) throw new Error(`exportação ${formato}: HTTP ${r.status()}`);
  return r.body();
};

async function abrirDoc(): Promise<Page> {
  const p = ctx.pages().find((x) => x.url().includes(est.doc!)) ?? (await ctx.newPage());
  await p.goto(`https://docs.google.com/document/d/${est.doc}/edit`, { waitUntil: "domcontentloaded" });
  await p.waitForSelector(".kix-appview-editor", { timeout: 60000 });
  await p.waitForTimeout(6000);
  await p.bringToFront();
  return p;
}

async function inserirSumario() {
  const p = await abrirDoc();
  await p.locator(".kix-appview-editor").click({ position: { x: 700, y: 300 } });
  await p.keyboard.press("Control+Home");
  await p.keyboard.press("Control+f");
  await p.waitForTimeout(800);
  await p.keyboard.type("Sumário");
  await p.keyboard.press("Enter");
  await p.waitForTimeout(800);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(500);
  await p.keyboard.press("End");
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Alt+/");
  await p.waitForTimeout(1000);
  await p.keyboard.type("sumário", { delay: 60 });
  await p.waitForTimeout(1800);
  await p.getByText("Inserir sumário com caracteres líderes", { exact: false }).first().click();
  await p.waitForTimeout(5000);
  await p.screenshot({ path: path.join(SAIDA, "teorico-sumario.png") });
  console.log("sumário inserido (confira saida/teorico-sumario.png)");
}

async function baixar() {
  const [pdf, docx] = await Promise.all([exportar("pdf"), exportar("docx")]);
  fs.writeFileSync(PDF, pdf);
  fs.writeFileSync(path.join(SAIDA, "teorico.docx"), docx);
  const fontes = [...new Set([...pdf.toString("latin1").matchAll(/\/BaseFont\s*\/\w+\+([\w-]+)/g)].map((m) => m[1]))];
  for (const f of ["Roboto-Light", "Roboto-Regular", "Roboto-Bold"]) if (!fontes.includes(f)) console.warn(`ATENÇÃO: ${f} não está no PDF`);
  console.log("fontes no PDF:", fontes.join(", "));
  console.log("PDF:", PDF, `${Math.round(pdf.length / 1024)} KB`);
}

try {
  if (etapas.includes("script")) await rodarScript("gerarTrabalho");
  if (etapas.includes("sumario")) await inserirSumario();
  if (etapas.includes("formatar")) await rodarScript("formatarSumario");
  if (etapas.includes("baixar")) await baixar();
  process.exit(0);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
