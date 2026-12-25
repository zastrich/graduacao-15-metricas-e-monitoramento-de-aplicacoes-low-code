/**
 * Launcher da instância local do n8n (versionada em n8n/instancia).
 *
 * Nunca usa o n8n global: resolve o binário a partir de node_modules do projeto
 * e força N8N_USER_FOLDER para o diretório da instância do projeto.
 *
 * Subcomandos: start [--tunel] | version | export | import | verificar-restauracao
 *
 * start --tunel: abre antes um túnel HTTPS (cloudflared portátil em n8n/tunel/,
 * quick tunnel *.trycloudflare.com) e inicia o n8n com WEBHOOK_URL apontando
 * para ele. Necessário para o Telegram (webhooks e botões de aprovação).
 * A URL muda a cada execução e fica gravada em n8n/tunel/url.txt.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerEnv } from './lib/env.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// scripts/02-trabalho-tecnico/n8n/ -> raiz do projeto
const RAIZ = path.resolve(__dirname, '..', '..', '..');

export const INSTANCIA_DIR = path.join(RAIZ, 'n8n', 'instancia');
export const DADOS_DIR = path.join(INSTANCIA_DIR, '.n8n');
export const AMBIENTE_ENV = path.join(INSTANCIA_DIR, 'ambiente.env');
export const WORKFLOWS_DIR = path.join(RAIZ, 'n8n', 'workflows');
export const MANIFESTO = path.join(WORKFLOWS_DIR, 'manifesto.json');
export const PORTA_PADRAO = 5678;
/** Única pasta que os nós de arquivo do n8n podem ler (base de conhecimento do S01). */
export const CONHECIMENTO_DIR = path.join(RAIZ, 'n8n', 'conhecimento');
export const TUNEL_DIR = path.join(RAIZ, 'n8n', 'tunel');
export const TUNEL_BIN = path.join(TUNEL_DIR, 'cloudflared.exe');
export const TUNEL_URL_ARQ = path.join(TUNEL_DIR, 'url.txt');

/** Extrai a URL pública do quick tunnel do log do cloudflared (ou null). */
export function extrairUrlTunel(texto: string): string | null {
  const m = texto.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  return m ? m[0] : null;
}

/** WEBHOOK_URL do n8n a partir da URL do túnel (com barra final). */
export function webhookDoTunel(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

/** Caminho do binário do n8n dentro da instância local. */
export function binarioN8n(): string {
  return path.join(INSTANCIA_DIR, 'node_modules', 'n8n', 'bin', 'n8n');
}

/** Monta o ambiente para o processo do n8n, forçando o user folder do projeto. */
export function montarAmbiente(
  base: Record<string, string | undefined>,
  arquivoEnv: Record<string, string>,
): Record<string, string | undefined> {
  const env = { ...base, ...arquivoEnv };
  // N8N_USER_FOLDER é sempre o da instância do projeto — não pode ser sobrescrito.
  env.N8N_USER_FOLDER = INSTANCIA_DIR;
  // Os nós "Read/Write Files from Disk" só enxergam a base de conhecimento.
  env.N8N_RESTRICT_FILE_ACCESS_TO = CONHECIMENTO_DIR;
  return env;
}

/** Verifica se uma porta TCP está ocupada em localhost. */
export function portaOcupada(porta: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(800);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(false));
    socket.connect(porta, '127.0.0.1');
  });
}

/** Monta os argumentos do export para cada workflow do manifesto. */
export function argsExport(
  manifesto: Array<{ id: string; arquivo: string }>,
): string[][] {
  return manifesto.map((item) => [
    'export:workflow',
    `--id=${item.id}`,
    `--output=${path.join(WORKFLOWS_DIR, item.arquivo)}`,
    '--pretty',
  ]);
}

/** Monta os argumentos do import separado a partir do diretório de workflows. */
export function argsImport(dir: string = WORKFLOWS_DIR): string[] {
  return ['import:workflow', '--separate', `--input=${dir}`];
}

function lerManifesto(): Array<{ id: string; arquivo: string }> {
  if (!fs.existsSync(MANIFESTO)) return [];
  const texto = fs.readFileSync(MANIFESTO, 'utf8').trim();
  if (texto === '') return [];
  return JSON.parse(texto);
}

function garantirBinario(): string {
  const bin = binarioN8n();
  if (!fs.existsSync(bin)) {
    console.error(
      'Binário do n8n não encontrado na instância local.\n' +
        `Esperado em: ${bin}\n` +
        'Rode primeiro: npm run n8n:install',
    );
    process.exit(1);
  }
  return bin;
}

function executarN8n(
  bin: string,
  args: string[],
  envExtra: Record<string, string> = {},
): number {
  const env = montarAmbiente(
    { ...process.env, ...envExtra },
    lerEnv(AMBIENTE_ENV),
  );
  const r = spawnSync(process.execPath, [bin, ...args], {
    stdio: 'inherit',
    env: env as NodeJS.ProcessEnv,
  });
  return r.status ?? 1;
}

/** Sobe o cloudflared e espera a URL pública aparecer no log. */
function abrirTunel(porta: number, limiteMs = 60_000): Promise<{ url: string; processo: ChildProcess }> {
  if (!fs.existsSync(TUNEL_BIN)) {
    console.error(`cloudflared não encontrado em ${TUNEL_BIN}.\nBaixe a versão portátil (ver assets/trabalho/SPIKE-ETAPA-2.md).`);
    process.exit(1);
  }
  const processo = spawn(TUNEL_BIN, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${porta}`], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => {
      processo.kill();
      reject(new Error(`o cloudflared não informou a URL em ${limiteMs / 1000} s`));
    }, limiteMs);
    const ler = (buf: Buffer) => {
      log += buf.toString();
      const url = extrairUrlTunel(log);
      if (url) {
        clearTimeout(timer);
        processo.stdout?.removeAllListeners('data');
        processo.stderr?.removeAllListeners('data');
        // Continua drenando a saída para o processo não travar no buffer.
        processo.stdout?.resume();
        processo.stderr?.resume();
        resolve({ url, processo });
      }
    };
    processo.stdout?.on('data', ler);
    processo.stderr?.on('data', ler);
    processo.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`o cloudflared encerrou (código ${code}) antes de informar a URL`));
    });
  });
}

/** Espera o n8n ficar saudável e roda registrar-telegram.ts. */
async function registrarTelegram(porta: number, vivo: () => boolean): Promise<void> {
  for (let i = 0; i < 90 && vivo(); i++) {
    const ok = await fetch(`http://localhost:${porta}/healthz/readiness`).then((r) => r.ok, () => false);
    if (ok) {
      const tsx = path.join(RAIZ, 'scripts', 'node_modules', 'tsx', 'dist', 'cli.mjs');
      const script = path.join(RAIZ, 'scripts', '02-trabalho-tecnico', 'n8n', 'registrar-telegram.ts');
      spawn(process.execPath, [tsx, script], { stdio: 'inherit' });
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

async function cmdStart(comTunel: boolean): Promise<void> {
  const bin = garantirBinario();
  const envArquivo = lerEnv(AMBIENTE_ENV);
  const porta = Number(envArquivo.N8N_PORT ?? PORTA_PADRAO);

  if (await portaOcupada(porta)) {
    console.error(
      `A porta ${porta} já está em uso.\n` +
        'Provavelmente a instância GLOBAL do n8n está rodando. ' +
        'Encerre-a (Ctrl+C no terminal dela) antes de iniciar a instância do projeto.',
    );
    process.exit(1);
  }

  const env = montarAmbiente({ ...process.env }, envArquivo);
  let tunel: ChildProcess | undefined;
  if (comTunel) {
    console.log('Abrindo túnel HTTPS (cloudflared)...');
    try {
      const t = await abrirTunel(porta);
      tunel = t.processo;
      env.WEBHOOK_URL = webhookDoTunel(t.url);
      fs.writeFileSync(TUNEL_URL_ARQ, `${t.url}\n`);
      console.log(`Túnel ativo: ${t.url} (gravado em ${TUNEL_URL_ARQ})`);
      console.log('Atenção: com o túnel ativo, webhooks e formulários dos workflows ativos ficam públicos.');
    } catch (e) {
      console.error(`Falha ao abrir o túnel: ${(e as Error).message}`);
      process.exit(1);
    }
  }

  console.log(`Iniciando n8n local (dados em ${DADOS_DIR}) na porta ${porta}...`);
  const filho = spawn(process.execPath, [bin, 'start'], {
    stdio: 'inherit',
    env: env as NodeJS.ProcessEnv,
  });
  const encerrarTunel = () => {
    if (tunel && tunel.exitCode === null) tunel.kill();
    fs.rmSync(TUNEL_URL_ARQ, { force: true });
  };
  // A URL do túnel mudou: registra de novo o webhook do Telegram quando o n8n responder.
  if (comTunel) void registrarTelegram(porta, () => filho.exitCode === null);
  const repassar = (sinal: NodeJS.Signals) => filho.kill(sinal);
  process.on('SIGINT', () => repassar('SIGINT'));
  process.on('SIGTERM', () => repassar('SIGTERM'));
  tunel?.on('exit', (code) => {
    if (filho.exitCode === null) console.error(`Túnel encerrou (código ${code}); webhooks públicos indisponíveis.`);
  });
  filho.on('exit', (code) => {
    encerrarTunel();
    process.exit(code ?? 0);
  });
}

function cmdVersion(): void {
  const bin = garantirBinario();
  process.exit(executarN8n(bin, ['--version']));
}

function cmdExport(): void {
  const bin = garantirBinario();
  const manifesto = lerManifesto();
  if (manifesto.length === 0) {
    console.log('Manifesto vazio — nenhum workflow para exportar.');
    return;
  }
  fs.mkdirSync(WORKFLOWS_DIR, { recursive: true });
  for (const args of argsExport(manifesto)) {
    const code = executarN8n(bin, args);
    if (code !== 0) process.exit(code);
  }
  console.log(`Exportados ${manifesto.length} workflow(s) para ${WORKFLOWS_DIR}.`);
}

function cmdImport(): void {
  const bin = garantirBinario();
  process.exit(executarN8n(bin, argsImport()));
}

function cmdVerificarRestauracao(): void {
  // Concluído na Task 11.
  const bin = garantirBinario();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'n8n-restore-'));
  try {
    console.log(`Importando workflows numa base temporária: ${tmp}`);
    const code = executarN8n(bin, argsImport(), { N8N_USER_FOLDER: tmp });
    // montarAmbiente força N8N_USER_FOLDER de volta ao da instância; a
    // verificação completa (base isolada, re-export e diff) será finalizada na Task 11.
    if (code !== 0) process.exit(code);
    console.log('Verificação de restauração ainda será finalizada na Task 11.');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const sub = process.argv[2];
  switch (sub) {
    case 'start':
      await cmdStart(process.argv.includes('--tunel'));
      break;
    case 'version':
      cmdVersion();
      break;
    case 'export':
      cmdExport();
      break;
    case 'import':
      cmdImport();
      break;
    case 'verificar-restauracao':
      cmdVerificarRestauracao();
      break;
    default:
      console.error(
        'Uso: tsx n8n-local.ts <start|version|export|import|verificar-restauracao>',
      );
      process.exit(1);
  }
}

// Executa apenas quando chamado diretamente (não quando importado nos testes).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
