/**
 * Registra o webhook do Telegram (S04) na URL atual do túnel e confere o resultado.
 *
 * O quick tunnel muda de URL a cada início, e o n8n não registra de novo o Telegram Trigger
 * de um workflow que já estava ativo. Sem isso, o bot e os botões de aprovação ficam mudos.
 * `n8n:start:tunel` chama este script sozinho. Uso manual: npm run n8n:registrar-telegram
 */
import fs from 'node:fs';
import path from 'node:path';
import { criarCliente } from './lib/api.ts';
import { lerEnv, obrigatorio } from './lib/env.ts';
import { ENV_PATH } from './lib/estado.ts';

const RAIZ = path.resolve(import.meta.dirname, '../../..');
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const token = obrigatorio(lerEnv(ENV_PATH), 'TELEGRAM_BOT_TOKEN');
const host = new URL(fs.readFileSync(path.join(RAIZ, 'n8n/tunel/url.txt'), 'utf8').trim()).host;
const manifesto = JSON.parse(fs.readFileSync(path.join(RAIZ, 'n8n/workflows/manifesto.json'), 'utf8')) as Array<{ codigo: string; id: string }>;
const id = manifesto.find((w) => w.codigo === 'S04')!.id;
const cliente = criarCliente();

/** Host do webhook registrado no Telegram (nunca imprime a URL da API, que contém o token). */
async function hostRegistrado(): Promise<string> {
  const r = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`, { signal: AbortSignal.timeout(10_000) });
  const url = ((await r.json()) as { result?: { url?: string } }).result?.url;
  return url ? new URL(url).host : '';
}

async function principal(): Promise<number> {
  for (let i = 1; i <= 6; i++) {
    try {
      if ((await hostRegistrado()) === host) {
        console.log(`✔ Webhook do Telegram registrado em ${host}`);
        return 0;
      }
      await cliente.request(`/workflows/${id}/deactivate`, { method: 'POST' }).catch(() => {});
      await esperar(2000); // o n8n remove e cria o webhook de forma assíncrona
      await cliente.request(`/workflows/${id}/activate`, { method: 'POST' });
      await esperar(3000);
    } catch {
      // O DNS do túnel novo pode levar alguns segundos para resolver no Telegram.
      console.log(`Webhook do Telegram: tentativa ${i} falhou, tentando de novo...`);
      await esperar(5000);
    }
  }
  if ((await hostRegistrado().catch(() => '')) === host) return 0;
  console.error('✖ Webhook do Telegram não registrado. Rode: npm run n8n:registrar-telegram');
  return 1;
}
process.exitCode = await principal();
