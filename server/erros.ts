/** Erro com mensagem escrita para quem está usando o sistema. */
export class Aviso extends Error {
  status: number;
  constructor(mensagem: string, status = 400) {
    super(mensagem);
    this.status = status;
  }
}
const FEMININOS = ['Turma', 'Pessoa', 'Campanha', 'Despesa', 'Restrição', 'Enquete', 'Data'];
export const naoEncontrado = (o: string) => new Aviso(`${o} não ${FEMININOS.includes(o) ? 'encontrada' : 'encontrado'}.`, 404);

/** Converte erros de validação das regras compartilhadas em Aviso. */
export function validar<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    throw new Aviso((e as Error).message);
  }
}
