import { randomBytes } from 'node:crypto';

export interface ErroRegistrado { codigo: string; em: string; rota: string; mensagem: string; pilha: string }
const QUANTOS = 50;

/** Últimos erros do servidor, para o dono ver em tela. Fica só na memória: reiniciar limpa, e o texto completo continua no log do processo. */
export function criarRegistro() {
  const erros: ErroRegistrado[] = [];
  return {
    listar: () => erros,
    /** `rota` é o modelo do endereço, como "GET /api/publico/evento/:token": o token de verdade não entra aqui. */
    anotar(rota: string, erro: any): ErroRegistrado {
      const novo = {
        codigo: randomBytes(4).toString('hex').toUpperCase(), em: new Date().toISOString(), rota,
        // O `detail` do PostgreSQL traz valores das linhas, como e-mails. Fica só no log.
        mensagem: [erro?.message ?? String(erro), erro?.code && `código ${erro.code}`, erro?.constraint && `regra ${erro.constraint}`].filter(Boolean).join(', '),
        pilha: String(erro?.stack ?? '').split('\n').slice(1, 9).map((l) => l.trim()).join('\n'),
      };
      erros.unshift(novo);
      erros.length = Math.min(erros.length, QUANTOS);
      console.error(`[${novo.codigo}] ${rota} falhou:`, erro);
      return novo;
    },
  };
}
export type Registro = ReturnType<typeof criarRegistro>;
