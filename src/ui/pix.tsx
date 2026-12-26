import { Copy } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useMemo, useState } from 'react';
import { pixCopiaECola } from '../../shared/pix.ts';
import { useCopiar } from './base.tsx';

export interface DestinoPix { chave: string; titular: string; cidade: string }

/** Paga um valor pelo Pix. O QR Code só aparece em tela grande: no celular, a pessoa copia o código. `para` é quem recebe, se a chave não tiver titular. */
export function PagarPix({ pix, para, centavos }: { pix: DestinoPix; para?: string; centavos: number }) {
  const copiar = useCopiar();
  const [qr, setQr] = useState('');
  const codigo = useMemo(() => pixCopiaECola({ ...pix, centavos }), [pix, centavos]);
  useEffect(() => {
    // Trocar o valor depressa não pode deixar na tela o QR Code do valor anterior.
    let atual = true;
    QRCode.toDataURL(codigo, { margin: 1, width: 440 }).then((imagem) => { if (atual) setQr(imagem); }, () => { if (atual) setQr(''); });
    return () => { atual = false; };
  }, [codigo]);
  return (
    <div className="space-y-3">
      {qr && <img src={qr} alt="QR Code do Pix" className="hidden size-44 sm:block" />}
      <p>Pix para <strong>{pix.titular || para}</strong>.<br /><span className="text-lapis [overflow-wrap:anywhere]">Chave {pix.chave}</span></p>
      <button type="button" className="botao botao-principal w-full" onClick={() => void copiar(codigo, 'Código Pix copiado. Cole no aplicativo do banco.')}><Copy size={18} aria-hidden /> Copiar código Pix</button>
    </div>
  );
}
