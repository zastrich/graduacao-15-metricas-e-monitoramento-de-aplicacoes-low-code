/** Gera assets/roteiro/ROTEIRO-PITCH.md a partir do narracao.json e das durações reais dos áudios. */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const RAIZ = path.resolve(import.meta.dirname, "../../..");
const FP = path.join(import.meta.dirname, "ffmpeg", "ffprobe.exe");
const RESPIRO = 0.4;
const INFO: Record<string, [string, string, string[]]> = {
  "01-problema": ["Problema", "Problema", ["Slide `01.html`: o alerta que não explica, os quatro passos manuais e a apresentação do Sentinela."]],
  "02-solucao": ["Solução e integrações", "Solução", ["Slide `02.html`: falha ou pergunta → contexto → diagnóstico → aprovação → ação → métrica, com os sistemas integrados."]],
  "03-rag": ["RAG, embeddings e base vetorial", "Tecnologias", ["Execução 197 do S01, que indexou os 72 trechos no pgvector."]],
  "04-mcp": ["Servidor MCP e agente", "Tecnologias", ["Canvas do S02, com as 8 ferramentas.", "Execução do S04-AG: Gemini, reserva, memória, MCP Client Tool e saída estruturada."]],
  "05-falha": ["Demonstração: da falha ao diagnóstico", "Demonstração prática", ["Execução com erro 401 no DEMO-EST.", "F14-A agrupando o incidente.", "S03 chamando o agente e registrando o pedido."]],
  "06-aprovacao": ["Demonstração: aprovação e ação", "Demonstração prática", ["Diagnóstico no Telegram.", "Pedido de aprovação, com os botões.", "Execução do S05 depois da decisão.", "Confirmação no Telegram."]],
  "07-perguntas": ["Perguntas, recusa e injeção", "Monitoramento e confiabilidade", ["Slide `07.html` com as interações reais 63 e 64."]],
  "08-metricas": ["Métricas e qualidade", "Monitoramento e confiabilidade", ["Painel do S06, janela de 7 dias.", "Execução 537 do S07: 15 perguntas de referência."]],
  "09-beneficios": ["Benefícios e evolução", "Benefícios", ["Lista de workflows no n8n.", "Slide `09.html`: números e próximos passos."]],
};
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const dur = (f: string) => parseFloat(spawnSync(FP, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join(RAIZ, "assets/roteiro/audio", f)], { encoding: "utf8" }).stdout) + RESPIRO;
let t = 0;
const blocos = (JSON.parse(fs.readFileSync(path.join(RAIZ, "assets/roteiro/narracao.json"), "utf8")) as { arquivo: string; texto: string }[]).map((b, i) => {
  const d = dur(b.arquivo), ini = t; t += d;
  const [titulo, item, cues] = INFO[b.arquivo.replace(".mp3", "")];
  return { ...b, n: i + 1, d, ini, fim: t, titulo, item, cues };
});
const link = (() => { try { return fs.readFileSync(path.join(RAIZ, "assets/roteiro/ROTEIRO-PITCH.md"), "utf8").match(/\*\*Link do vídeo publicado:\*\* (.+)/)?.[1]; } catch { return undefined; } })();
fs.writeFileSync(path.join(RAIZ, "assets/roteiro/ROTEIRO-PITCH.md"), `# Roteiro do Vídeo de Pitch: Sentinela

**Duração total:** ${mmss(t)} (${t.toFixed(1).replace(".", ",")} s; limite do trabalho: 4:00)
**Vídeo montado:** \`assets/video/pitch.mp4\` (1920×1080, 30 fps, H.264 + AAC)
**Narração:** voz clonada (ElevenLabs, \`eleven_multilingual_v2\`, velocidade 1.14), em \`assets/roteiro/audio/\`; textos em \`assets/roteiro/narracao.json\`
**Escopo:** só o que foi feito neste trabalho.

| # | Bloco | Item do enunciado | Início | Duração |
|---|-------|-------------------|--------|---------|
${blocos.map((b) => `| ${b.n} | ${b.titulo} | ${b.item} | ${mmss(b.ini)} | ${b.d.toFixed(1).replace(".", ",")} s |`).join("\n")}

As durações são as dos áudios, medidas com ffprobe, mais 0,4 s de respiro por bloco.

---

${blocos.map((b) => `## ${b.n}. ${b.titulo} (${mmss(b.ini)} a ${mmss(b.fim)})\n\n**Narração:** "${b.texto}"\n\n**Cue de tela:**\n${b.cues.map((c, i) => `${i + 1}. ${c}`).join("\n")}\n`).join("\n")}
---

## Como produzir de novo

A partir de \`scripts/\`:

1. \`npm run n8n:start:tunel\`
2. \`npx tsx 04-video-pitch/video/abrir-logins.mts\` (login manual no n8n e no Telegram Web)
3. \`npm run n8n:e2e-sentinela -- --so 1\` e aprovar no Telegram; anotar os números em \`04-video-pitch/video/cenas.json\`
4. \`npx tsx 04-video-pitch/audio/gerar-narracao.ts\`
5. \`npx tsx 04-video-pitch/video/gravar.mts\`
6. \`npx tsx 04-video-pitch/video/montar.mts\`
7. \`npx tsx 04-video-pitch/video/gerar-roteiro.mts\` (atualiza as durações deste arquivo)

**Cuidados:** não exibir o painel de dados das execuções (guarda o Bearer), a senha do painel nem a lista de chats do Telegram.

**Link do vídeo publicado:** ${link ?? "_(a preencher depois do upload)_"}
`);
console.log("roteiro:", mmss(t));
