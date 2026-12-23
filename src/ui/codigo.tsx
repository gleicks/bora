import { useState, type FormEvent } from 'react';
import { api, type ErroApi } from '../api.ts';
import type { Usuario } from '../paginas/Area.tsx';
import { Campo, useAcao } from './base.tsx';

/** O campo do código serve para o aplicativo e, se a pessoa pedir, para um código de reserva. */
export function CampoCodigo({ reserva }: { reserva?: boolean }) {
  return reserva
    ? <Campo rotulo="Código de reserva" dica="Um dos 10 que você guardou. Cada um vale uma vez."><input key="r" className="campo" name="codigo" autoComplete="off" autoCapitalize="characters" spellCheck={false} minLength={10} maxLength={20} required data-foco autoFocus /></Campo>
    : <Campo rotulo="Código do aplicativo" dica="Os 6 números que aparecem agora no seu aplicativo autenticador."><input key="a" className="campo" name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" title="6 números" maxLength={7} required data-foco autoFocus /></Campo>;
}
export const codigoDe = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return { codigo: String(new FormData(e.currentTarget).get('codigo')) }; };

/** Segunda etapa da entrada, depois da senha ou do Google. */
export function FormCodigo({ pronto, voltar }: { pronto: (u: Usuario) => void; voltar: () => void }) {
  const { ocupado, executar } = useAcao();
  const [reserva, setReserva] = useState(false);
  function enviar(e: FormEvent<HTMLFormElement>) {
    const corpo = codigoDe(e);
    void executar(async () => {
      try {
        pronto(await api('POST', '/api/login/codigo', corpo));
      } catch (erro) {
        if ((erro as ErroApi).status === 410) voltar();
        throw erro;
      }
    });
  }
  return (
    <>
      <form onSubmit={enviar} className="space-y-4">
        <CampoCodigo reserva={reserva} />
        <button className="botao botao-principal w-full" disabled={ocupado}>{ocupado ? 'Conferindo' : 'Entrar'}</button>
      </form>
      <div className="mt-4 flex flex-wrap justify-between gap-x-4">
        <button type="button" className="link min-h-11" onClick={() => setReserva(!reserva)}>{reserva ? 'Usar o aplicativo' : 'Usar um código de reserva'}</button>
        <button type="button" className="link min-h-11" onClick={voltar}>Voltar</button>
      </div>
      <p className="mt-2 text-lapis">Ficou sem o celular e sem os códigos? O dono deste servidor pode desligar a verificação da sua conta.</p>
    </>
  );
}
