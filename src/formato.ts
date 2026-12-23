const TZ = 'America/Sao_Paulo';
type D = Date | string;

export const reais = (centavos: number) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const plural = (n: number, um: string, varios: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
export const hora = (d: D) => new Date(d).toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
export const dia = (d: D) => new Date(d).toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' });
export const diaLongo = (d: D) => new Date(d).toLocaleDateString('pt-BR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
/** "sáb., 10/01", com o ano ("01/01/27") só quando não é o atual. */
export const diaCurto = (d: D) => {
  const ano = (x: D) => new Date(x).toLocaleDateString('pt-BR', { timeZone: TZ, year: 'numeric' });
  return new Date(d).toLocaleDateString('pt-BR', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit', ...(ano(d) === ano(new Date()) ? {} : { year: '2-digit' }) }).replace('.', '');
};
export const diaHora = (d: D) => `${dia(d)} às ${hora(d)}`;

/** Data sem horário, como "2026-12-31". */
export const diaDe = (iso: string) => dia(`${iso}T12:00:00-03:00`);
/** "R$ 1 bilhão", "R$ 3,5 milhões", para estimativas. */
export function reaisCurto(c: number): string {
  const v = c / 100;
  const n = (x: number) => x.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  if (v >= 1e9) return `R$ ${n(v / 1e9)} ${v >= 2e9 ? 'bilhões' : 'bilhão'}`;
  if (v >= 1e6) return `R$ ${n(v / 1e6)} ${v >= 2e6 ? 'milhões' : 'milhão'}`;
  return reais(c);
}

/** "2026-12-31T22:00", para campos de data e hora, sempre no horário de Brasília. */
export const paraCampo = (d: D) => new Date(d).toLocaleString('sv-SE', { timeZone: TZ }).slice(0, 16).replace(' ', 'T');
// O Brasil não adota horário de verão desde 2019.
export const doCampo = (v: string) => new Date(`${v}:00-03:00`).toISOString();

export function falta(d: D): string {
  const min = Math.floor((+new Date(d) - Date.now()) / 60_000);
  if (min < 0) return 'já passou';
  if (min < 60) return `falta${min === 1 ? '' : 'm'} ${plural(min, 'minuto', 'minutos')}`;
  const h = Math.floor(min / 60);
  if (h < 48) return `falta${h === 1 ? '' : 'm'} ${plural(h, 'hora', 'horas')}`;
  return `faltam ${Math.floor(h / 24)} dias`;
}

/** Lê "1.234,56", "1234,56" ou "20" e devolve centavos; null se não for um valor. */
export function centavos(texto: string): number | null {
  const t = texto.replace(/[R$\s]/g, '');
  if (!/^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t.replace(/\./g, '').replace(',', '.')) * 100);
}
export const valorCampo = (c: number) => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });

export function telefone(t: string): string {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(t);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : t;
}
export const linkWhatsApp = (numero: string, mensagem: string) => `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`;
