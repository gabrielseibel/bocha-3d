import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** substitui um service worker já instalado: apaga os caches do jogo e se remove */
const REMOVE = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('bocha3d-')) await caches.delete(k);
  await self.registration.unregister();
})()));
`;

/**
 * Gera dist/sw.js com a lista de arquivos da versão.
 * Para desligar em produção use `enabled: false` e publique: NÃO apague o sw.js,
 * senão quem já o instalou continua com ele.
 */
export function serviceWorker({ enabled }: { enabled: boolean }): Plugin {
  return {
    name: 'bocha-service-worker',
    apply: 'build',
    config: () => ({ define: { __SERVICE_WORKER__: JSON.stringify(enabled) } }),
    writeBundle(options, bundle) {
      const out = join(options.dir!, 'sw.js');
      if (!enabled) {
        writeFileSync(out, REMOVE);
        return;
      }
      // só as fontes que o português usa: os outros alfabetos e o .woff antigo ficam de fora
      const names = Object.keys(bundle).filter((f) => f.startsWith('assets/') && !f.endsWith('.map') && !f.endsWith('.woff') && !/-(latin-ext|vietnamese)-/.test(f));
      const files = ['./', 'favicon.svg', ...names.sort()];
      const source = readFileSync(new URL('../src/sw.js', import.meta.url), 'utf8');
      const hash = createHash('sha256').update(source).update(files.join());
      for (const f of ['index.html', 'favicon.svg']) hash.update(readFileSync(join(options.dir!, f)));
      const code = source.replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12))).replace("['__FILES__']", JSON.stringify(files, null, 2));
      writeFileSync(out, code);
    },
  };
}
