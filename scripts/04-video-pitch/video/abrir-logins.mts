/**
 * Abre o navegador com perfil dedicado (scripts/04-video-pitch/video/.perfil, fora do Git) e as abas
 * usadas nos prints e no pitch do Sentinela, para o usuário fazer login uma única vez.
 * A sessão fica salva no perfil. Com a janela aberta, a porta CDP 9222 permite que
 * `npm run n8n:capturar-prints` e o gravador do pitch usem o navegador já logado.
 * Uso: npx tsx 04-video-pitch/video/abrir-logins.mts   (feche a janela ao terminar)
 */
import { chromium } from "playwright-core";
import path from "node:path";
import { lerEnv } from "../../02-trabalho-tecnico/n8n/lib/env.ts";

export const CHROME = "C:/Users/zas/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe";
export const PERFIL = path.resolve(import.meta.dirname, ".perfil");

// O id do bot é o prefixo do token; o token em si não é usado aqui.
const BOT_ID = (lerEnv(path.resolve(import.meta.dirname, "../../.env")).TELEGRAM_BOT_TOKEN ?? "").split(":")[0];

const URLS = [
  "http://localhost:5678/home/workflows",
  `https://web.telegram.org/a/#${BOT_ID}`,
];

const ctx = await chromium.launchPersistentContext(PERFIL, {
  executablePath: CHROME,
  headless: false,
  viewport: null,
  args: ["--remote-debugging-port=9222"],
});
const first = ctx.pages()[0] ?? (await ctx.newPage());
await first.goto(URLS[0]).catch(() => {});
for (const u of URLS.slice(1)) {
  const p = await ctx.newPage();
  p.goto(u).catch(() => {});
}
console.log("Navegador aberto (CDP 9222). Faça login no n8n e no Telegram Web; deixe a janela aberta para os prints.");
await new Promise<void>((r) => ctx.on("close", () => r()));
