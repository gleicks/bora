import { copyFileSync, existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { semear } from './dados-demo.ts';
import { gravar } from './gravar-demo.ts';

/** Gera a demonstração como uma página da landing page, na pasta vizinha `bora-site`. */
const site = fileURLToPath(new URL('../../bora-site/public/', import.meta.url));
if (!existsSync(site)) throw new Error(`Não achei a landing page em ${site}`);
const demo = await semear();
const respostas = await gravar(demo);
const em = new Date().toISOString();
await demo.app.close();
await demo.db.fechar();
const sem = respostas['/api/loterias'].filter((l: any) => !l.resultado).map((l: any) => l.loteria);
if (sem.length) throw new Error(`Sem resultado agora: ${sem.join(', ')}. Tente de novo em alguns minutos.`);

await build({ mode: 'demo', base: '/demo/', logLevel: 'warn', build: { outDir: `${site}demo`, emptyOutDir: true } });
writeFileSync(`${site}demo/dados.json`, JSON.stringify({ em, respostas }));
copyFileSync(new URL('./comprovante.png', import.meta.url), `${site}demo/comprovante.png`);
console.log(`Demonstração gravada em ${site}demo, com ${Object.keys(respostas).length} respostas.`);
