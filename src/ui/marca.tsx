import type { LoteriaId } from '../../shared/loterias.ts';
import bora from './logo/bora.webp';
import logo from './logo/logo.webp';
import simbolo from './logo/simbolo.webp';

/** Folha apontando para cima, com a ponta no centro do desenho (24, 24). */
const CORACAO = 'M24 23.2C17 17.4 12.4 12.8 15.2 7.4 17.2 3.6 22 4.2 24 8 26 4.2 30.8 3.6 32.8 7.4 35.6 12.8 31 17.4 24 23.2Z';
const PETALA = 'M24 22.5C18.5 17.5 17 13 17.6 9.4 18.2 5.6 20.8 3.2 24 3.2S29.8 5.6 30.4 9.4C31 13 29.5 17.5 24 22.5Z';

/**
 * Desenhos próprios do BORA, não os logotipos oficiais da Caixa.
 * Cada loteria tem um trevo diferente, para ser reconhecida também sem a cor.
 */
const DESENHO: Record<LoteriaId, { folhas: number; forma: string; largura: number; alternar?: boolean; centro?: 'bola' | 'mais' }> = {
  megasena: { folhas: 6, forma: PETALA, largura: 1 },
  lotofacil: { folhas: 4, forma: CORACAO, largura: 0.98 },
  quina: { folhas: 5, forma: CORACAO, largura: 0.76 },
  lotomania: { folhas: 10, forma: PETALA, largura: 0.5 },
  duplasena: { folhas: 6, forma: PETALA, largura: 1, alternar: true },
  timemania: { folhas: 5, forma: PETALA, largura: 1.2, centro: 'bola' },
  diadesorte: { folhas: 8, forma: PETALA, largura: 0.66, centro: 'bola' },
  supersete: { folhas: 7, forma: PETALA, largura: 0.8 },
  maismilionaria: { folhas: 4, forma: CORACAO, largura: 0.98, centro: 'mais' },
};

/** Usa a cor do texto em volta. `fundo` é a cor atrás do trevo, para recortar o centro. */
export function Trevo({ loteria, tamanho = 32, fundo = '#fff', className = '' }: { loteria: LoteriaId; tamanho?: number; fundo?: string; className?: string }) {
  const d = DESENHO[loteria];
  return (
    <svg viewBox="0 0 48 48" width={tamanho} height={tamanho} fill="currentColor" aria-hidden className={`shrink-0 ${className}`}>
      {Array.from({ length: d.folhas }, (_, i) => (
        <path key={i} d={d.forma} opacity={d.alternar && i % 2 ? 0.5 : 1}
          transform={`rotate(${(360 / d.folhas) * i + (d.folhas === 4 ? 45 : 0)} 24 24) translate(24 0) scale(${d.largura} 1) translate(-24 0)`} />
      ))}
      {d.centro === 'bola' && <circle cx="24" cy="24" r="5.5" stroke={fundo} strokeWidth="2.5" />}
      {d.centro === 'mais' && <><circle cx="24" cy="24" r="7.5" stroke={fundo} strokeWidth="2.5" /><path d="M24 20.2v7.6M20.2 24h7.6" stroke={fundo} strokeWidth="2.4" strokeLinecap="round" /></>}
    </svg>
  );
}

/** Só o desenho da logo, decorativo. */
export function Simbolo({ tamanho = 34 }: { tamanho?: number | string }) {
  return <img src={simbolo} alt="" width={240} height={222} style={{ height: tamanho }} className="w-auto shrink-0" />;
}
/** Versão curta, para o cabeçalho. O "Eventos & Encontros" ficaria ilegível nesse tamanho. */
export function Marca() {
  return <span className="inline-flex items-center gap-2.5"><Simbolo tamanho={42} /><img src={bora} alt="BORA" width={300} height={78} className="h-5 w-auto" /></span>;
}
/** Logo completa. O texto é azul-escuro, então precisa de fundo claro. */
export function Logo({ className = '' }: { className?: string }) {
  return <img src={logo} alt="BORA, Eventos & Encontros" width={1000} height={414} className={`h-auto ${className}`} />;
}
/** Marca do GitHub, que a biblioteca de ícones não traz. */
export const GitHub = () => <svg viewBox="0 0 24 24" width={18} height={18} fill="currentColor" aria-hidden><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" /></svg>;
