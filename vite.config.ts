import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  define: { __VERSAO__: JSON.stringify(version) },
  plugins: [react(), tailwindcss()],
  // Fontes embutidas em data: seriam barradas pela política de segurança do servidor.
  build: { assetsInlineLimit: 0 },
  // O servidor compara Origin com Host. O atalho em texto do Vite trocaria o Host e barraria todo envio.
  server: { proxy: { '/api': { target: 'http://127.0.0.1:3000', changeOrigin: false } } },
});
