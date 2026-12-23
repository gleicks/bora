import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { Campo, Dialogo, Papel, useAcao, useCopiar } from '../ui/base.tsx';
import { CampoCodigo, codigoDe } from '../ui/codigo.tsx';
import { useUsuario } from './Area.tsx';

/** Em Conta: liga, troca os códigos de reserva e desliga. */
export function DuasEtapas() {
  const { usuario, setDados } = useUsuario();
  const [janela, setJanela] = useState<'ligar' | 'codigos' | 'desligar' | null>(null);
  const mudar = (duasEtapas: boolean) => setDados({ ...usuario, duasEtapas });
  return (
    <Papel>
      <h2 className="text-xl">Verificação em duas etapas</h2>
      <p className="mt-1 mb-3 text-lapis">{usuario.duasEtapas
        ? 'Ligada. Para entrar, além da senha ou do Google, é preciso o código do aplicativo.'
        : 'Opcional. Além da senha ou do Google, a entrada pede um código do seu celular. Quem descobrir a sua senha não consegue entrar.'}</p>
      {usuario.duasEtapas ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="botao" onClick={() => setJanela('codigos')}>Novos códigos de reserva</button>
          <button type="button" className="botao botao-perigo" onClick={() => setJanela('desligar')}>Desligar</button>
        </div>
      ) : <button type="button" className="botao" onClick={() => setJanela('ligar')}>Ligar</button>}
      {janela === 'ligar' && <Ligar aoLigar={() => mudar(true)} aoFechar={() => setJanela(null)} />}
      {janela === 'codigos' && <NovosCodigos aoFechar={() => setJanela(null)} />}
      {janela === 'desligar' && <Desligar aoDesligar={() => { mudar(false); setJanela(null); }} aoFechar={() => setJanela(null)} />}
    </Papel>
  );
}

function Ligar({ aoLigar, aoFechar }: { aoLigar: () => void; aoFechar: () => void }) {
  const { usuario } = useUsuario();
  const { ocupado, executar } = useAcao();
  const copiar = useCopiar();
  const [dados, setDados] = useState<{ segredo: string; endereco: string } | null>(null);
  const [qr, setQr] = useState('');
  const [codigos, setCodigos] = useState<string[] | null>(null);
  useEffect(() => { if (dados) QRCode.toDataURL(dados.endereco, { margin: 1, width: 440 }).then(setQr, () => setQr('')); }, [dados]);

  if (codigos) return <CodigosReserva codigos={codigos} aoFechar={aoFechar} />;
  if (!dados) {
    return (
      <Dialogo titulo="Ligar a verificação em duas etapas" aoFechar={aoFechar}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const senha = new FormData(e.currentTarget).get('senha'); void executar(async () => setDados(await api('POST', '/api/duas-etapas/iniciar', senha ? { senha } : {}))); }}>
          <p>Você vai precisar de um aplicativo autenticador no celular, como Google Authenticator, Microsoft Authenticator ou Aegis.</p>
          {usuario.temSenha && <Campo rotulo="Sua senha"><input className="campo" name="senha" type="password" autoComplete="current-password" required data-foco /></Campo>}
          <button className="botao botao-principal w-full" disabled={ocupado}>Continuar</button>
        </form>
      </Dialogo>
    );
  }
  return (
    <Dialogo key="ler" titulo="Leia o código no aplicativo" aoFechar={aoFechar}>
      <form className="space-y-4" onSubmit={(e) => { const corpo = codigoDe(e); void executar(async () => { const r = await api<{ codigos: string[] }>('POST', '/api/duas-etapas/ativar', corpo); setCodigos(r.codigos); aoLigar(); }, 'Verificação em duas etapas ligada.'); }}>
        <p>No aplicativo, escolha adicionar uma conta e aponte a câmera para a imagem.</p>
        {qr && <img src={qr} alt="QR Code para o aplicativo autenticador" width={220} height={220} className="mx-auto" />}
        <p>Está no próprio celular? <a className="link" href={dados.endereco}>Abrir no aplicativo</a> ou digite esta chave:</p>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 rounded-xl bg-balcao px-3 py-2.5 [overflow-wrap:anywhere]">{dados.segredo.match(/.{1,4}/g)!.join(' ')}</code>
          <button type="button" className="botao botao-pequeno" onClick={() => void copiar(dados.segredo, 'Chave copiada.')}>Copiar</button>
        </div>
        <CampoCodigo />
        <button className="botao botao-principal w-full" disabled={ocupado}>Ligar</button>
      </form>
    </Dialogo>
  );
}

function CodigosReserva({ codigos, aoFechar }: { codigos: string[]; aoFechar: () => void }) {
  const copiar = useCopiar();
  const texto = `Códigos de reserva do BORA. Cada um vale uma vez.\n\n${codigos.join('\n')}\n`;
  function baixar() {
    const url = URL.createObjectURL(new Blob([texto], { type: 'text/plain;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: 'bora-codigos-de-reserva.txt' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return (
    <Dialogo key="codigos" titulo="Guarde seus códigos de reserva" aoFechar={aoFechar}>
      <p>Se você ficar sem o celular, um destes códigos entra no lugar dele. Eles não aparecem de novo.</p>
      <ul className="my-4 grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-xl bg-balcao p-4 text-center font-mono">{codigos.map((c) => <li key={c}>{c}</li>)}</ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="botao" onClick={() => void copiar(texto, 'Códigos copiados.')}>Copiar</button>
        <button type="button" className="botao" onClick={baixar}>Baixar</button>
        <button type="button" className="botao botao-principal ml-auto" onClick={aoFechar}>Já guardei</button>
      </div>
    </Dialogo>
  );
}

function NovosCodigos({ aoFechar }: { aoFechar: () => void }) {
  const { ocupado, executar } = useAcao();
  const [codigos, setCodigos] = useState<string[] | null>(null);
  if (codigos) return <CodigosReserva codigos={codigos} aoFechar={aoFechar} />;
  return (
    <Dialogo titulo="Novos códigos de reserva" aoFechar={aoFechar}>
      <form className="space-y-4" onSubmit={(e) => { const corpo = codigoDe(e); void executar(async () => setCodigos((await api('POST', '/api/duas-etapas/codigos', corpo)).codigos)); }}>
        <p>Os códigos anteriores deixam de valer.</p>
        <CampoCodigo />
        <button className="botao botao-principal w-full" disabled={ocupado}>Criar códigos</button>
      </form>
    </Dialogo>
  );
}

function Desligar({ aoDesligar, aoFechar }: { aoDesligar: () => void; aoFechar: () => void }) {
  const { ocupado, executar } = useAcao();
  const [reserva, setReserva] = useState(false);
  return (
    <Dialogo titulo="Desligar a verificação em duas etapas" aoFechar={aoFechar}>
      <form className="space-y-4" onSubmit={(e) => { const corpo = codigoDe(e); void executar(async () => { await api('POST', '/api/duas-etapas/desligar', corpo); aoDesligar(); }, 'Verificação em duas etapas desligada.'); }}>
        <p>A entrada volta a pedir só a senha ou o Google.</p>
        <CampoCodigo reserva={reserva} />
        <button type="button" className="link min-h-11" onClick={() => setReserva(!reserva)}>{reserva ? 'Usar o aplicativo' : 'Usar um código de reserva'}</button>
        <button className="botao botao-perigo w-full" disabled={ocupado}>Desligar</button>
      </form>
    </Dialogo>
  );
}
