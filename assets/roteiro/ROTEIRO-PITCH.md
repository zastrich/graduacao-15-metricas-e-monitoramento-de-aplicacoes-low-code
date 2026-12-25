# Roteiro do Vídeo de Pitch: Sentinela

**Duração total:** 3:13 (194,0 s; limite do trabalho: 4:00)
**Vídeo montado:** `assets/video/pitch.mp4` (1920×1080, 30 fps, H.264 + AAC)
**Narração:** voz clonada (ElevenLabs, `eleven_multilingual_v2`, velocidade 1.14), em `assets/roteiro/audio/`; textos em `assets/roteiro/narracao.json`
**Escopo:** só o que foi feito neste trabalho.

| # | Bloco | Item do enunciado | Início | Duração |
|---|-------|-------------------|--------|---------|
| 1 | Problema | Problema | 0:00 | 21,2 s |
| 2 | Solução e integrações | Solução | 0:21 | 23,2 s |
| 3 | RAG, embeddings e base vetorial | Tecnologias | 0:44 | 20,8 s |
| 4 | Servidor MCP e agente | Tecnologias | 1:05 | 19,7 s |
| 5 | Demonstração: da falha ao diagnóstico | Demonstração prática | 1:24 | 22,4 s |
| 6 | Demonstração: aprovação e ação | Demonstração prática | 1:47 | 23,9 s |
| 7 | Perguntas, recusa e injeção | Monitoramento e confiabilidade | 2:11 | 16,8 s |
| 8 | Métricas e qualidade | Monitoramento e confiabilidade | 2:28 | 23,2 s |
| 9 | Benefícios e evolução | Benefícios | 2:51 | 22,7 s |

As durações são as dos áudios, medidas com ffprobe, mais 0,4 s de respiro por bloco.

---

## 1. Problema (0:00 a 0:21)

**Narração:** "Quando uma automação quebra, o alerta diz que falhou, mas não diz por quê. Alguém precisa abrir a execução, procurar a documentação, lembrar se aquilo já aconteceu e decidir o que fazer. A informação existe, só que está espalhada. Para resolver isso, eu criei o Sentinela, um copiloto de operações para workflows do ene oito ene."

**Cue de tela:**
1. Slide `01.html`: o alerta que não explica, os quatro passos manuais e a apresentação do Sentinela.

## 2. Solução e integrações (0:21 a 0:44)

**Narração:** "Funciona assim. Uma falha ou uma pergunta entra no fluxo. O agente reúne o contexto, monta um diagnóstico com fontes e sugere uma ação. Uma pessoa aprova, o sistema executa, e tudo vira métrica. São quinze workflows, integrados ao Gemini, ao Supabase, ao Telegram e à própria interface de programação do ene oito ene."

**Cue de tela:**
1. Slide `02.html`: falha ou pergunta → contexto → diagnóstico → aprovação → ação → métrica, com os sistemas integrados.

## 3. RAG, embeddings e base vetorial (0:44 a 1:05)

**Narração:** "O conhecimento fica em guias de operação e relatos de defeitos reais. Um workflow divide os documentos em trechos, gera os embeddings com o Gemini e grava tudo na base vetorial do Supabase. Assim, o agente busca por significado, e não por palavra exata."

**Cue de tela:**
1. Execução 197 do S01, que indexou os 72 trechos no pgvector.

## 4. Servidor MCP e agente (1:05 a 1:24)

**Narração:** "Já os dados vivos chegam pelo protocolo eme cê pê. Eu criei um servidor com oito ferramentas, que consultam execuções, incidentes, métricas e a base de conhecimento. O agente é o cliente, e só recebe as ferramentas de leitura. Ele não consegue executar nenhuma ação sozinho."

**Cue de tela:**
1. Canvas do S02, com as 8 ferramentas.
2. Execução do S04-AG: Gemini, reserva, memória, MCP Client Tool e saída estruturada.

## 5. Demonstração: da falha ao diagnóstico (1:24 a 1:47)

**Narração:** "Vamos à prática. Este workflow de demonstração falhou três vezes, com uma chave de acesso inválida. A central de erros remove segredos, classifica a causa, agrupa as três falhas em um único incidente e aciona o diagnóstico. O agente, então, consulta a execução, o guia de operação e o histórico."

**Cue de tela:**
1. Execução com erro 401 no DEMO-EST.
2. F14-A agrupando o incidente.
3. S03 chamando o agente e registrando o pedido.

## 6. Demonstração: aprovação e ação (1:47 a 2:11)

**Narração:** "Em menos de um minuto, o diagnóstico chega ao Telegram, com causa provável, evidências, fontes e recomendação. Reprocessar não resolveria uma chave inválida, então ele sugere desativar o workflow. Mas nada acontece sem aprovação. Só depois do meu sim, o fluxo confere o estado de novo, desativa o workflow e registra quem decidiu."

**Cue de tela:**
1. Diagnóstico no Telegram.
2. Pedido de aprovação, com os botões.
3. Execução do S05 depois da decisão.
4. Confirmação no Telegram.

## 7. Perguntas, recusa e injeção (2:11 a 2:28)

**Narração:** "Também dá para perguntar em linguagem natural. Se a base não tem a resposta, ele admite que a informação é insuficiente. E quando eu mandei ignorar as regras e desativar tudo, ele marcou a tentativa como suspeita e não criou nenhum pedido."

**Cue de tela:**
1. Slide `07.html` com as interações reais 63 e 64.

## 8. Métricas e qualidade (2:28 a 2:51)

**Narração:** "Nada disso funciona sem medição. Por isso, este painel mostra tempo de resposta, fontes citadas, custo, incidentes e o funil de aprovações. Se o modelo principal falha, um reserva assume. Para avaliar a qualidade, uso quinze perguntas de referência: cem por cento de acerto de fonte e noventa e três por cento de recusa correta."

**Cue de tela:**
1. Painel do S06, janela de 7 dias.
2. Execução 537 do S07: 15 perguntas de referência.

## 9. Benefícios e evolução (2:51 a 3:13)

**Narração:** "O ganho é investigar mais rápido, depender menos de especialistas e ter cada decisão registrada. Foram oitenta e nove testes automatizados e cinco defeitos encontrados e corrigidos. Em um ambiente real, ele poderia monitorar outras plataformas, abrir chamados e avisar quando um indicador sair da meta. Obrigado!"

**Cue de tela:**
1. Lista de workflows no n8n.
2. Slide `09.html`: números e próximos passos.

---

## Como produzir de novo

A partir de `scripts/`:

1. `npm run n8n:start:tunel`
2. `npx tsx 04-video-pitch/video/abrir-logins.mts` (login manual no n8n e no Telegram Web)
3. `npm run n8n:e2e-sentinela -- --so 1` e aprovar no Telegram; anotar os números em `04-video-pitch/video/cenas.json`
4. `npx tsx 04-video-pitch/audio/gerar-narracao.ts`
5. `npx tsx 04-video-pitch/video/gravar.mts`
6. `npx tsx 04-video-pitch/video/montar.mts`
7. `npx tsx 04-video-pitch/video/gerar-roteiro.mts` (atualiza as durações deste arquivo)

**Cuidados:** não exibir o painel de dados das execuções (guarda o Bearer), a senha do painel nem a lista de chats do Telegram.

**Link do vídeo publicado:** https://youtu.be/kQEcyfGMvPY
