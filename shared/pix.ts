import { normalizar } from './loterias.ts';

export type TipoPix = 'cpf' | 'cnpj' | 'celular' | 'email' | 'aleatoria';
export const TIPOS_PIX: { id: TipoPix; nome: string }[] = [
  { id: 'cpf', nome: 'CPF' },
  { id: 'celular', nome: 'Celular' },
  { id: 'email', nome: 'E-mail' },
  { id: 'aleatoria', nome: 'Chave aleatória' },
  { id: 'cnpj', nome: 'CNPJ' },
];

function digitosCpf(d: string): boolean {
  if (/^(\d)\1+$/.test(d)) return false;
  for (const t of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < t; i++) soma += Number(d[i]) * (t + 1 - i);
    if (((soma * 10) % 11) % 10 !== Number(d[t])) return false;
  }
  return true;
}

/** Devolve a chave no formato do Banco Central ou lança um erro que pode ser mostrado à pessoa. */
export function normalizarChave(tipo: TipoPix, chave: string): string {
  const c = chave.trim();
  const numeros = c.replace(/\D/g, '');
  switch (tipo) {
    case 'cpf':
      if (numeros.length !== 11 || !digitosCpf(numeros)) throw new Error('Este CPF não é válido. Confira os números da chave Pix.');
      return numeros;
    case 'cnpj': {
      const cnpj = c.toUpperCase().replace(/[^0-9A-Z]/g, '');
      if (cnpj.length !== 14) throw new Error('O CNPJ da chave Pix precisa ter 14 caracteres.');
      return cnpj;
    }
    case 'celular': {
      const n = numeros.length > 11 && numeros.startsWith('55') ? numeros.slice(2) : numeros;
      if (n.length !== 11) throw new Error('Informe o celular da chave Pix com DDD, como 43 99999-0000.');
      return `+55${n}`;
    }
    case 'email':
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c) || c.length > 77) throw new Error('O e-mail da chave Pix não é válido.');
      return c.toLowerCase();
    case 'aleatoria':
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(c)) throw new Error('A chave aleatória tem 36 caracteres, com traços. Copie e cole do aplicativo do banco.');
      return c.toLowerCase();
  }
}

export function crc16(texto: string): string {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(texto)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const campo = (id: string, valor: string) => id + String(valor.length).padStart(2, '0') + valor;
const limpo = (texto: string, max: number) => normalizar(texto).replace(/[^A-Z0-9 .-]/g, '').slice(0, max).trim();

/** Monta o "Pix copia e cola" estático (BR Code) com valor definido. */
export function pixCopiaECola(d: { chave: string; titular: string; cidade: string; centavos: number }): string {
  const corpo = [
    campo('00', '01'),
    campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', d.chave)),
    campo('52', '0000'),
    campo('53', '986'),
    campo('54', (d.centavos / 100).toFixed(2)),
    campo('58', 'BR'),
    campo('59', limpo(d.titular, 25) || 'ORGANIZADOR'),
    campo('60', limpo(d.cidade, 15) || 'BRASIL'),
    campo('62', campo('05', '***')),
    '6304',
  ].join('');
  return corpo + crc16(corpo);
}
