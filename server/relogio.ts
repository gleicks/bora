import { apurarSozinho } from './apurar.ts';
import type { BuscarCaixa } from './caixa.ts';
import { manterSessoes } from './campanhas.ts';
import type { Banco } from './db.ts';
import { lembrar } from './lembretes.ts';
import { enviarAvisos, servicoDePush } from './push.ts';

const MINUTO = 60_000;

/** O que acontece sem ninguém abrir o BORA. Devolve a função que para tudo. */
export async function ligarRelogio(db: Banco, buscar: BuscarCaixa | null) {
  const push = await servicoDePush(db);
  const tarefas: [nome: string, cada: number, fazer: () => Promise<unknown>][] = [
    // As sessões de jogo que passam dão lugar a novas.
    ['criar as próximas sessões de jogo', 6 * 60 * MINUTO, () => manterSessoes(db)],
    ['preparar os lembretes', 10 * MINUTO, () => lembrar(db)],
    ['buscar os resultados dos bolões', 10 * MINUTO, async () => { if (buscar) await apurarSozinho(db, buscar); }],
    ['enviar os avisos', MINUTO / 2, () => enviarAvisos(db, push)],
  ];
  const relogios = tarefas.map(([nome, cada, fazer]) => {
    let ocupado = false;
    const rodar = async () => {
      // Uma rodada demorada não se acumula com a seguinte.
      if (ocupado) return;
      ocupado = true;
      try { await fazer(); } catch (e) { console.error(`Não foi possível ${nome}:`, e); } finally { ocupado = false; }
    };
    void rodar();
    return setInterval(rodar, cada);
  });
  return () => relogios.forEach(clearInterval);
}
