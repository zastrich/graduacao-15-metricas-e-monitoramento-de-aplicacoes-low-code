/**
 * Spike da etapa 2: MCP servidor (MCP Server Trigger) + cliente (MCP Client Tool num AI Agent).
 * Cria/atualiza dois workflows [SPIKE] na instância local, ativa e testa:
 *   1. um cliente MCP externo (SDK oficial) lista e chama a ferramenta do servidor;
 *   2. um AI Agent (Gemini) no n8n consome a mesma ferramenta pelo MCP Client Tool.
 * Uso: npx tsx 02-trabalho-tecnico/n8n/spike-mcp.ts   |   --remover para apagar os workflows
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { criarCliente } from './lib/api.ts';
import { lerCredenciais, RAIZ } from './lib/estado.ts';

const api = criarCliente();
const BASE = 'http://localhost:5678';
const CAMINHO_MCP = 'sentinela-spike';
const gemini = lerCredenciais().gemini;

const servidor = {
  name: '[SPIKE] MCP servidor',
  nodes: [
    { id: 's1', name: 'MCP Server Trigger', type: '@n8n/n8n-nodes-langchain.mcpTrigger', typeVersion: 2.1, position: [0, 0], webhookId: 'a6b1c1f0-0000-4000-8000-000000000001', parameters: { path: CAMINHO_MCP } },
    {
      id: 's2', name: 'status_fluxos', type: '@n8n/n8n-nodes-langchain.toolCode', typeVersion: 1.3, position: [200, 200],
      parameters: {
        description: 'Retorna a saúde atual dos workflows monitorados (taxa de sucesso nas últimas 24 h).',
        language: 'javaScript',
        jsCode: "return JSON.stringify({ gerado_em: new Date().toISOString(), fluxos: [{ workflow: 'F06', sucesso_24h: 0.82, falhas_24h: 3, causa_principal: 'credencial' }, { workflow: 'F07', sucesso_24h: 1, falhas_24h: 0 }] });",
      },
    },
  ],
  connections: { status_fluxos: { ai_tool: [[{ node: 'MCP Server Trigger', type: 'ai_tool', index: 0 }]] } },
  settings: { executionOrder: 'v1' },
};

const cliente = {
  name: '[SPIKE] MCP cliente',
  nodes: [
    { id: 'c1', name: 'Webhook', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 0], webhookId: 'a6b1c1f0-0000-4000-8000-000000000002', parameters: { httpMethod: 'POST', path: 'spike-mcp-cliente', responseMode: 'lastNode' } },
    {
      id: 'c2', name: 'Agente', type: '@n8n/n8n-nodes-langchain.agent', typeVersion: 3.1, position: [250, 0],
      parameters: { promptType: 'define', text: '={{ $json.body.pergunta }}', options: { systemMessage: 'Você é o Sentinela. Use as ferramentas para responder com dados; cite a ferramenta usada.', maxIterations: 4 } },
    },
    { id: 'c3', name: 'Gemini', type: '@n8n/n8n-nodes-langchain.lmChatGoogleGemini', typeVersion: 1.2, position: [150, 220], parameters: { modelName: 'models/gemini-3.5-flash-lite', options: { temperature: 0 } }, credentials: { googlePalmApi: { id: gemini.id, name: gemini.nome } } },
    { id: 'c4', name: 'MCP ops-tools', type: '@n8n/n8n-nodes-langchain.mcpClientTool', typeVersion: 1.4, position: [350, 220], parameters: { endpointUrl: `${BASE}/mcp/${CAMINHO_MCP}`, serverTransport: 'httpStreamable', authentication: 'none', include: 'all' } },
  ],
  connections: {
    Webhook: { main: [[{ node: 'Agente', type: 'main', index: 0 }]] },
    Gemini: { ai_languageModel: [[{ node: 'Agente', type: 'ai_languageModel', index: 0 }]] },
    'MCP ops-tools': { ai_tool: [[{ node: 'Agente', type: 'ai_tool', index: 0 }]] },
  },
  settings: { executionOrder: 'v1' },
};

async function publicar(wf: typeof servidor | typeof cliente): Promise<string> {
  const lista: any = await api.request('/workflows?limit=250');
  const existente = lista.data.find((w: any) => w.name === wf.name);
  const corpo = { method: existente ? 'PUT' : 'POST', body: JSON.stringify(wf), headers: { 'content-type': 'application/json' } };
  const r: any = await api.request(existente ? `/workflows/${existente.id}` : '/workflows', corpo);
  await api.request(`/workflows/${r.id}/activate`, { method: 'POST' });
  console.log(`publicado e ativo: ${wf.name} (${r.id})`);
  return r.id;
}

if (process.argv.includes('--remover')) {
  const lista: any = await api.request('/workflows?limit=250');
  for (const w of lista.data.filter((x: any) => x.name.startsWith('[SPIKE]'))) {
    await api.request(`/workflows/${w.id}/deactivate`, { method: 'POST' }).catch(() => {});
    await api.request(`/workflows/${w.id}`, { method: 'DELETE' });
    console.log('removido', w.name);
  }
  process.exit(0);
}

await publicar(servidor);
const idCliente = await publicar(cliente);

// 1) Cliente MCP externo (SDK oficial instalado junto com o n8n)
const req = createRequire(path.join(RAIZ, 'n8n', 'instancia', 'node_modules', 'x.js'));
const { Client } = req('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = req('@modelcontextprotocol/sdk/client/streamableHttp.js');
const mcp = new Client({ name: 'spike-sentinela', version: '0.0.1' });
await mcp.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp/${CAMINHO_MCP}`)));
const ferramentas = await mcp.listTools();
console.log('[cliente externo] ferramentas:', ferramentas.tools.map((t: any) => t.name).join(', '));
const res = await mcp.callTool({ name: 'status_fluxos', arguments: {} });
console.log('[cliente externo] resposta:', JSON.stringify(res.content).slice(0, 200));
await mcp.close();

// 2) AI Agent do n8n consumindo o servidor pelo MCP Client Tool
const t0 = Date.now();
const r = await fetch(`${BASE}/webhook/spike-mcp-cliente`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pergunta: 'Qual workflow está com problema agora e qual a causa principal?' }) });
console.log(`[agente n8n] HTTP ${r.status} em ${Date.now() - t0} ms:`, (await r.text()).slice(0, 500));
const ex: any = await api.request(`/executions?workflowId=${idCliente}&limit=1&includeData=true`);
const run = ex.data[0]?.data?.resultData?.runData ?? {};
console.log('[agente n8n] nós executados:', Object.keys(run).join(', '), '| status:', ex.data[0]?.status);
