export interface Compromisso { titulo: string; em: Date | string; local: string; mapa: string }

const DURACAO = 3 * 3600_000;
const utc = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
const escapar = (t: string) => t.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
/** O formato limita cada linha a 75 bytes. Com 35 caracteres, nem acentos passam disso. */
const dobrar = (linha: string) => (linha.match(/.{1,35}/gu) ?? ['']).join('\r\n ');

/** Arquivo de calendário. Nunca leva o link pessoal, que é secreto. */
export function arquivoAgenda(c: Compromisso, agora = new Date()): string {
  const inicio = new Date(c.em);
  const id = `${+inicio}-${encodeURIComponent(c.titulo).replace(/[^A-Za-z0-9]/g, '').slice(0, 40)}@bora`;
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BORA//Agenda//PT', 'BEGIN:VEVENT', `UID:${id}`, `DTSTAMP:${utc(agora)}`,
    `DTSTART:${utc(inicio)}`, `DTEND:${utc(new Date(+inicio + DURACAO))}`, `SUMMARY:${escapar(c.titulo)}`,
    ...(c.local ? [`LOCATION:${escapar(c.local)}`] : []), ...(c.mapa ? [`DESCRIPTION:${escapar(c.mapa)}`] : []),
    'END:VEVENT', 'END:VCALENDAR', '',
  ].map((l) => (l ? dobrar(l) : l)).join('\r\n');
}

export function linkGoogleAgenda(c: Compromisso): string {
  const inicio = new Date(c.em);
  const p = new URLSearchParams({ action: 'TEMPLATE', text: c.titulo, dates: `${utc(inicio)}/${utc(new Date(+inicio + DURACAO))}`, location: c.local, details: c.mapa });
  return `https://calendar.google.com/calendar/render?${p}`;
}
