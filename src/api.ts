import { useCallback, useEffect, useState } from 'react';

export class ErroApi extends Error {
  status: number;
  constructor(m: string, status: number) { super(m); this.status = status; }
}

export async function api<T = any>(metodo: string, url: string, corpo?: unknown): Promise<T> {
  const arquivo = corpo instanceof Blob;
  let r: Response;
  try {
    r = await fetch(url, {
      method: metodo,
      headers: corpo === undefined ? {} : { 'content-type': arquivo ? corpo.type : 'application/json' },
      ...(corpo === undefined ? {} : { body: arquivo ? corpo : JSON.stringify(corpo) }),
    });
  } catch {
    throw new ErroApi('Sem conexão com o servidor. Verifique a internet e tente de novo.', 0);
  }
  const dados = await r.json().catch(() => null);
  if (!r.ok) throw new ErroApi(dados?.erro ?? 'O servidor não respondeu como esperado. Tente de novo.', r.status);
  return dados as T;
}

/** Busca dados ao abrir a tela e quando a aba volta a ficar visível. */
export function useDados<T>(url: string) {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState<ErroApi | null>(null);
  const recarregar = useCallback(async () => {
    try {
      setDados(await api<T>('GET', url));
      setErro(null);
    } catch (e) {
      setErro(e as ErroApi);
    }
  }, [url]);
  useEffect(() => {
    setDados(null);
    void recarregar();
    const aoVoltar = () => { if (document.visibilityState === 'visible') void recarregar(); };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, [recarregar]);
  return { dados, setDados, erro, recarregar };
}

/** Reduz fotos de celular antes do envio. PDFs seguem como estão. */
export async function prepararArquivo(arquivo: File): Promise<Blob> {
  if (arquivo.type === 'application/pdf') return arquivo;
  let imagem: ImageBitmap;
  try {
    imagem = await createImageBitmap(arquivo);
  } catch {
    throw new Error('Não consegui abrir este arquivo. Envie uma foto, um print da tela ou um PDF.');
  }
  const escala = Math.min(1, 2000 / Math.max(imagem.width, imagem.height));
  const tela = document.createElement('canvas');
  tela.width = Math.round(imagem.width * escala);
  tela.height = Math.round(imagem.height * escala);
  const c = tela.getContext('2d')!;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, tela.width, tela.height);
  c.drawImage(imagem, 0, 0, tela.width, tela.height);
  return new Promise((ok, erro) => tela.toBlob((b) => (b ? ok(b) : erro(new Error('Não consegui preparar a foto. Tente outra.'))), 'image/jpeg', 0.85));
}
