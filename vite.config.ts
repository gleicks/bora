import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/** Deixa uma cópia comprimida ao lado de cada arquivo de texto. O servidor escolhe qual enviar, sem comprimir a cada pedido. */
function comprimir(): Plugin {
  let pasta = 'dist';
  return {
    name: 'comprimir', apply: 'build',
    configResolved(c) { pasta = join(c.root, c.build.outDir); },
    closeBundle() {
      for (const f of readdirSync(pasta, { recursive: true, encoding: 'utf8' })) {
        if (!/\.(js|css|html|svg|webmanifest)$/.test(f)) continue;
        const conteudo = readFileSync(join(pasta, f));
        if (conteudo.length < 1024) continue;
        writeFileSync(join(pasta, `${f}.br`), brotliCompressSync(conteudo));
        writeFileSync(join(pasta, `${f}.gz`), gzipSync(conteudo, { level: 9 }));
      }
    },
  };
}

/** A licença das fontes pede que o texto dela acompanhe os arquivos. A das bibliotecas sai em licencas.md. */
const licencaFontes = (): Plugin => ({
  name: 'licenca-fontes', apply: 'build',
  generateBundle() {
    const textos = ['@fontsource-variable/onest', '@fontsource/bakbak-one'].map((f) => readFileSync(new URL(`./node_modules/${f}/LICENSE`, import.meta.url), 'utf8'));
    this.emitFile({ type: 'asset', fileName: 'licencas-fontes.txt', source: textos.join('\n\n') });
  },
});

/** A demonstração troca a entrada pela que não usa servidor, e dispensa a instalação como aplicativo. */
const paginaDemo = (): Plugin => ({
  name: 'pagina-demo',
  transformIndexHtml: { order: 'pre', handler: (html) => html.replace('/src/main.tsx', '/src/demo.ts').replace(/.*rel="manifest".*\r?\n/, '').replace('<title>BORA</title>', '<title>Demonstração do BORA</title>') },
});

export default defineConfig(({ mode }) => ({
  define: { __VERSAO__: JSON.stringify(version), __DEMO__: String(mode === 'demo') },
  // O Cloudflare comprime sozinho os arquivos da demonstração.
  plugins: [react(), tailwindcss(), licencaFontes(), mode === 'demo' ? paginaDemo() : comprimir()],
  // Fontes embutidas em data: seriam barradas pela política de segurança do servidor.
  build: { assetsInlineLimit: 0, license: { fileName: 'licencas.md' } },
  // O servidor compara Origin com Host. O atalho em texto do Vite trocaria o Host e barraria todo envio.
  server: { proxy: { '/api': { target: 'http://127.0.0.1:3000', changeOrigin: false } } },
}));
