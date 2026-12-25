/**
 * Spike da etapa 2: o Telegram aceita a instância local?
 *  - getWebhookInfo: o bot já tem webhook configurado?
 *  - botão de URL apontando para localhost (modo de aprovação por link do Send and Wait).
 * Uso: npx tsx 02-trabalho-tecnico/n8n/spike-telegram.ts
 */
import { lerEnv, obrigatorio } from './lib/env.ts';
import { ENV_PATH } from './lib/estado.ts';

const env = lerEnv(ENV_PATH);
const tg = (m: string, corpo?: unknown) =>
  fetch(`https://api.telegram.org/bot${obrigatorio(env, 'TELEGRAM_BOT_TOKEN')}/${m}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo ?? {}),
  }).then((r) => r.json() as Promise<any>);

const info = await tg('getWebhookInfo');
console.log('webhook atual:', info.result?.url ? '(configurado)' : '(nenhum)', '| pendentes:', info.result?.pending_update_count);
const me = await tg('getMe');
console.log('bot:', me.result?.username);
const r = await tg('sendMessage', {
  chat_id: obrigatorio(env, 'TELEGRAM_CHAT_ID'),
  text: '[SPIKE Sentinela] teste de botão de aprovação apontando para localhost (pode ignorar).',
  reply_markup: { inline_keyboard: [[{ text: 'Aprovar', url: 'http://localhost:5678/webhook-waiting/123?approved=true' }]] },
});
console.log('botão com URL localhost:', r.ok ? 'ACEITO' : `RECUSADO (${r.description})`);
