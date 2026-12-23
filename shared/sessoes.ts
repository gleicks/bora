export type Frequencia = 'semanal' | 'quinzenal' | 'mensal' | 'avulsa';
export const FREQUENCIAS: { id: Frequencia; nome: string }[] = [
  { id: 'semanal', nome: 'Toda semana' }, { id: 'quinzenal', nome: 'A cada duas semanas' }, { id: 'mensal', nome: 'Uma vez por mês' }, { id: 'avulsa', nome: 'Sem repetição' },
];
export const SESSOES_FUTURAS = 8;

const DIA = 86_400_000;
// O Brasil não adota horário de verão desde 2019. As contas usam campos UTC de uma data deslocada para Brasília.
const FUSO = 3 * 3_600_000;
const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const ORDINAL = ['primeir', 'segund', 'terceir', 'quart', 'últim'];

/** "Primeiro sábado" vem da data da primeira sessão. O quinto vira o último, porque nem todo mês tem cinco. */
function posicao(inicio: Date) {
  const d = new Date(+inicio - FUSO);
  return { semana: Math.min(5, Math.ceil(d.getUTCDate() / 7)), dia: d.getUTCDay(), hora: +d % DIA };
}
function noMes(ano: number, mes: number, p: ReturnType<typeof posicao>): Date {
  let dia: number;
  if (p.semana === 5) {
    const ultimo = new Date(Date.UTC(ano, mes + 1, 0));
    dia = ultimo.getUTCDate() - ((ultimo.getUTCDay() - p.dia + 7) % 7);
  } else {
    dia = 1 + ((p.dia - new Date(Date.UTC(ano, mes, 1)).getUTCDay() + 7) % 7) + (p.semana - 1) * 7;
  }
  return new Date(Date.UTC(ano, mes, dia) + p.hora + FUSO);
}

/** As próximas `n` datas da regra, estritamente depois de `depois`. */
export function proximasDatas(inicio: Date, freq: Frequencia, depois: Date, n: number): Date[] {
  const saida: Date[] = [];
  if (freq === 'avulsa') return saida;
  if (freq === 'mensal') {
    const p = posicao(inicio);
    const base = new Date(Math.max(+inicio, +depois) - FUSO);
    for (let m = 0; saida.length < n; m++) {
      const d = noMes(base.getUTCFullYear(), base.getUTCMonth() + m, p);
      if (d > depois && d >= inicio) saida.push(d);
    }
    return saida;
  }
  const passo = (freq === 'semanal' ? 7 : 14) * DIA;
  let k = Math.max(0, Math.floor((+depois - +inicio) / passo) + 1);
  while (saida.length < n) saida.push(new Date(+inicio + k++ * passo));
  return saida;
}

/** "Todo primeiro sábado do mês", para mostrar a regra escolhida. */
export function descreverRegra(inicio: Date, freq: Frequencia): string {
  const p = posicao(inicio);
  const fem = p.dia >= 1 && p.dia <= 5;
  const dia = `${SEMANA[p.dia]}${fem ? '-feira' : ''}`;
  if (freq === 'semanal') return `${fem ? 'Toda' : 'Todo'} ${dia}`;
  if (freq === 'quinzenal') return `${dia[0]!.toUpperCase()}${dia.slice(1)}, a cada duas semanas`;
  if (freq === 'mensal') return `${fem ? 'Toda' : 'Todo'} ${ORDINAL[p.semana - 1]}${fem ? 'a' : 'o'} ${dia} do mês`;
  return 'Datas combinadas uma a uma';
}

/** Dias até o próximo aniversário. Quem nasceu em 29/02 comemora em 28/02 nos outros anos. */
export function proximoAniversario(dia: number, mes: number, agora = new Date()): { data: string; faltam: number } {
  const hoje = new Date(+agora - FUSO);
  const zero = Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate());
  const em = (ano: number) => Date.UTC(ano, mes - 1, Math.min(dia, new Date(Date.UTC(ano, mes, 0)).getUTCDate()));
  let t = em(hoje.getUTCFullYear());
  if (t < zero) t = em(hoje.getUTCFullYear() + 1);
  return { data: new Date(t).toISOString().slice(0, 10), faltam: Math.round((t - zero) / DIA) };
}
