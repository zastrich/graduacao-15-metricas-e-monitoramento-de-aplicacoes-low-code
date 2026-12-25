/**
 * Registro dos workflows definidos em código neste projeto, na ordem de publicação
 * (dependências primeiro: SUB-LOG e F14-A são usados por todos).
 *
 * Base herdada do trabalho 2 (graduacao-14): SUB-LOG, F14-A e F14-B.
 * Os workflows do Sentinela (S01 a S06) entram aqui à medida que forem implementados.
 *
 * Os workflows monitorados (F01, F06, F07, AV-x) já existem na instância copiada;
 * seus JSONs de referência ficam em n8n/workflows/monitorados/ e não são publicados por aqui.
 */
import type { WorkflowJson } from '../lib/wf.ts';
import { subLog } from './sub-log.ts';
import { f14a } from './f14a.ts';
import { f14b } from './f14b.ts';
import { s01 } from './s01.ts';
import { s02, s02Ops } from './s02.ts';
import { s03 } from './s03.ts';
import { demo, demoEstoque } from './demo.ts';
import { s05 } from './s05.ts';
import { s06, s06Coleta } from './s06.ts';
import { s07 } from './s07.ts';
import { s04Agente, s04Bot } from './s04.ts';

export const WORKFLOWS: Array<() => WorkflowJson> = [subLog, f14a, f14b, s01, s02Ops, s02, demo, demoEstoque, s05, s04Agente, s03, s04Bot, s06Coleta, s06, s07];
