// Mostra os avisos do BORA na tela, com a página fechada. O envio chega vazio: o texto vem do servidor, com a sessão deste navegador.
const ULTIMO = '/ultimo-aviso';
let fila = Promise.resolve();

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Dois envios juntos esperam a vez, para o mesmo aviso não sair duas vezes.
self.addEventListener('push', (e) => e.waitUntil(fila = fila.then(mostrar, mostrar)));

async function mostrar() {
  const memoria = await caches.open('bora-avisos');
  const guardado = await memoria.match(ULTIMO);
  const depois = guardado ? await guardado.text() : '0';
  let avisos = [];
  try {
    const r = await fetch(`/api/avisos/novos?depois=${depois}`);
    if (r.ok) avisos = (await r.json()).avisos;
  } catch { /* Sem rede: sai o aviso geral, abaixo. */ }
  if (avisos.length) await memoria.put(ULTIMO, new Response(String(Math.max(...avisos.map((a) => a.id)))));
  // O navegador exige uma notificação a cada envio, mesmo quando o aviso já foi lido em outro aparelho.
  else return self.registration.showNotification('BORA', { body: 'Toque para ver os seus avisos.', tag: 'bora', icon: '/icone-192.png', data: { para: '/avisos' } });
  for (const a of avisos.reverse()) await self.registration.showNotification(a.titulo, { body: a.texto, tag: `aviso-${a.id}`, icon: '/icone-192.png', data: { para: a.para } });
}

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const para = new URL(e.notification.data?.para ?? '/avisos', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((abas) => {
    const aberta = abas.find((a) => a.url === para);
    return aberta ? aberta.focus() : self.clients.openWindow(para);
  }));
});
