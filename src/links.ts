/** Versão do aplicativo de Android, que se identifica no fim do nome do navegador. Fora dele, zero. A partir da 2, ele mostra avisos e recebe arquivo compartilhado. */
export const VERSAO_APP = Number(/ BoraApp\/(\d+)/.exec(navigator.userAgent)?.[1] ?? 0);
export const NO_APP = VERSAO_APP > 0;
/** De onde a pessoa tira o comprovante. */
export const DE_ONDE = VERSAO_APP >= 2 ? 'No aplicativo do banco, toque em Compartilhar e escolha o BORA. Também vale o print da tela ou o PDF.' : 'Pode ser o print da tela ou o PDF do banco.';
/** Endereço que o aplicativo reconhece e abre a tela de escolher o servidor. */
export const TROCAR_SERVIDOR = 'bora://servidor';
/** Endereço em que o aplicativo pede a permissão de notificação ou, se ela já foi respondida, abre os ajustes do Android. */
export const AVISOS_DO_CELULAR = 'bora://avisos';
/** Endereço em que o aplicativo oferece pôr o próximo evento na tela inicial do celular. */
export const PROXIMO_NA_TELA = 'bora://proximo';

/** Começo dos endereços que a pessoa copia e envia. Na demonstração, a tela vem depois do #, porque não há servidor para responder por cada uma. */
export const RAIZ = location.origin + (__DEMO__ ? `${import.meta.env.BASE_URL}#` : '');

/** Salva um texto como arquivo no aparelho. Dentro do aplicativo de Android, isto não funciona. */
export function baixar(texto: string, nome: string, tipo: string) {
  const url = URL.createObjectURL(new Blob([texto], { type: `${tipo};charset=utf-8` }));
  Object.assign(document.createElement('a'), { href: url, download: nome }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Endereço de uma foto ou PDF guardado. A demonstração usa sempre o mesmo comprovante de exemplo. */
export const arquivo = (url: string) => (__DEMO__ ? `${import.meta.env.BASE_URL}comprovante.png` : url);
