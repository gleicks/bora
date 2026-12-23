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
export function Simbolo({ tamanho = 34 }: { tamanho?: number }) {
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
