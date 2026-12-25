/**
 * Captura o painel de métricas do S06 (GET /webhook/sentinela/painel, Basic Auth) em PNG,
 * nos temas claro e escuro, para conferência visual e para as evidências do trabalho.
 *
 * Uso: npm run n8n:capturar-painel [-- --horas 168] [--saida ../assets/prints]
 * Usa o Chrome instalado (playwright-core, sem baixar navegador). A senha vem de scripts/.env.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { lerEnv, obrigatorio } from './lib/env.ts';
import { ENV_PATH, RAIZ } from './lib/estado.ts';

const env = lerEnv(ENV_PATH);
const BASE = (env.N8N_URL ?? 'http://localhost:5678').replace(/\/$/, '');
const arg = (nome: string, padrao: string) => {
  const i = process.argv.indexOf(`--${nome}`);
  return i > 0 ? process.argv[i + 1] : padrao;
};
const horas = arg('horas', '168');
const saida = path.resolve(arg('saida', path.join(RAIZ, 'assets', 'prints')));
fs.mkdirSync(saida, { recursive: true });

const navegador = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const tema of ['light', 'dark'] as const) {
    const ctx = await navegador.newContext({
      httpCredentials: { username: 'sentinela', password: obrigatorio(env, 'SENTINELA_PAINEL_SENHA') },
      colorScheme: tema,
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 1,
    });
    const pagina = await ctx.newPage();
    const resp = await pagina.goto(`${BASE}/webhook/sentinela/painel?horas=${horas}`, { waitUntil: 'networkidle' });
    if (resp?.status() !== 200) throw new Error(`Painel respondeu HTTP ${resp?.status()}`);
    await pagina.waitForTimeout(800); // animação dos gráficos
    const arquivo = path.join(saida, `s06-painel-${tema === 'light' ? 'claro' : 'escuro'}.png`);
    await pagina.screenshot({ path: arquivo, fullPage: true });
    console.log(`✔ ${path.relative(RAIZ, arquivo)}`);
    await ctx.close();
  }
} finally {
  await navegador.close();
}
