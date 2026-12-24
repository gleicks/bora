/** Começo dos endereços que a pessoa copia e envia. Na demonstração, a tela vem depois do #, porque não há servidor para responder por cada uma. */
export const RAIZ = location.origin + (__DEMO__ ? `${import.meta.env.BASE_URL}#` : '');

/** Endereço de uma foto ou PDF guardado. A demonstração usa sempre o mesmo comprovante de exemplo. */
export const arquivo = (url: string) => (__DEMO__ ? `${import.meta.env.BASE_URL}comprovante.png` : url);
