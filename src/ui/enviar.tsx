import { Upload } from 'lucide-react';
import type { ReactNode } from 'react';
import { api, prepararArquivo } from '../api.ts';
import { useAcao } from './base.tsx';

/** Botão que escolhe um arquivo, reduz a foto e envia. */
export function BotaoEnviar({ url, children, pronto, sucesso, principal }: { url: string; children: ReactNode; pronto: (r: any) => void; sucesso: string; principal?: boolean }) {
  const { ocupado, executar } = useAcao();
  return (
    <label className={`botao relative has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#6ea0ff] ${principal ? 'botao-principal' : ''} ${ocupado ? 'opacity-55' : ''}`}>
      <Upload size={18} aria-hidden /> {ocupado ? 'Enviando' : children}
      <input type="file" accept="image/*,application/pdf" className="absolute inset-0 cursor-pointer opacity-0" disabled={ocupado}
        onChange={(e) => {
          const arquivo = e.target.files?.[0];
          e.target.value = '';
          if (arquivo) void executar(async () => pronto(await api('POST', url, await prepararArquivo(arquivo))), sucesso);
        }} />
    </label>
  );
}
