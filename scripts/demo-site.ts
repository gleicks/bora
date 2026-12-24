import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { semear } from './dados-demo.ts';
import { gravar } from './gravar-demo.ts';

/** Gera a demonstração sem servidor: página da landing page, na pasta vizinha `bora-site`, ou arquivos do aplicativo, com `android`. */
const android = process.argv[2] === 'android';
const pasta = fileURLToPath(new URL(android ? '../android/app/src/main/assets/' : '../../bora-site/public/', import.meta.url));
if (android) mkdirSync(pasta, { recursive: true });
else if (!existsSync(pasta)) throw new Error(`Não achei a landing page em ${pasta}`);
const demo = await semear();
const respostas = await gravar(demo);
const em = new Date().toISOString();
await demo.app.close();
await demo.db.fechar();
const sem = respostas['/api/loterias'].filter((l: any) => !l.resultado).map((l: any) => l.loteria);
if (sem.length) throw new Error(`Sem resultado agora: ${sem.join(', ')}. Tente de novo em alguns minutos.`);

await build({ mode: 'demo', base: '/demo/', logLevel: 'warn', build: { outDir: `${pasta}demo`, emptyOutDir: true } });
writeFileSync(`${pasta}demo/dados.json`, JSON.stringify({ em, respostas }));
copyFileSync(new URL('./comprovante.png', import.meta.url), `${pasta}demo/comprovante.png`);
console.log(`Demonstração gravada em ${pasta}demo, com ${Object.keys(respostas).length} respostas.`);
