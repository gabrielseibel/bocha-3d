// Service worker: volta rápida ao jogo e partida sem internet.
// VERSION e FILES são preenchidos no build (tools/serviceWorker.ts).
//
// - Página: sempre da rede (revalidada), para ninguém ficar preso numa versão
//   antiga; o cache só responde sem internet ou se a rede passar de NETWORK_MS.
// - Arquivos com hash no nome: cache primeiro, nunca mudam de conteúdo.
// - Cada versão tem um cache completo, trocado inteiro: página e arquivos nunca se misturam.

const VERSION = '__VERSION__';
const FILES = ['__FILES__'];
// o domínio github.io é dividido com outros projetos: só mexer em caches com este prefixo
const PREFIX = 'bocha3d-';
const CACHE = PREFIX + VERSION;
const NETWORK_MS = 3000;
const ROOT = new URL('./', self.location.href).href;

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // com hash, aproveita o que a página acabou de baixar; sem hash, confere com o servidor
      await cache.addAll(FILES.map((f) => new Request(new URL(f, ROOT).href, { cache: f.startsWith('assets/') ? 'default' : 'no-cache' })));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

async function cached(url) {
  return (await caches.open(CACHE)).match(url);
}

async function page() {
  const ctrl = new AbortController();
  const network = fetch(ROOT, { cache: 'no-cache', signal: ctrl.signal });
  const late = new Promise((resolve) => setTimeout(resolve, NETWORK_MS));
  try {
    const res = await Promise.race([network, late]);
    if (res && res.status < 500) return res;
  } catch {
    /* sem internet */
  }
  const copy = await cached(ROOT);
  if (!copy) return network;
  // um pedido parado seguraria as próximas visitas: o navegador enfileira pedidos iguais
  network.catch(() => {});
  ctrl.abort();
  return copy;
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || !request.url.startsWith(ROOT)) return;
  const url = request.url.split(/[?#]/)[0];
  if (request.mode === 'navigate') {
    if (url === ROOT || url === ROOT + 'index.html') e.respondWith(page());
    return;
  }
  e.respondWith(cached(url).then((hit) => hit ?? fetch(request)));
});
