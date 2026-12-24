import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

const ROOT = 'https://exemplo.github.io/bocha-3d/';
const source = readFileSync(new URL('../src/sw.js', import.meta.url), 'utf8')
  .replace("'__VERSION__'", "'v2'")
  .replace("['__FILES__']", "['./', 'assets/jogo-abc.js']");

type Handler = (e: unknown) => void;

/** roda o sw.js com caches e rede de mentira */
function load(network: (url: string) => Promise<Response>, stored: Record<string, Record<string, string>> = {}) {
  const stores = new Map(Object.entries(stored).map(([k, v]) => [k, new Map(Object.entries(v))]));
  const open = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name)!;
    return Promise.resolve({
      match: (url: string) => Promise.resolve(m.has(url) ? new Response(m.get(url)) : undefined),
      addAll: async (reqs: Request[]) => {
        for (const r of reqs) m.set(r.url, await (await network(r.url)).text());
      },
    });
  };
  const caches = { open, keys: () => Promise.resolve([...stores.keys()]), delete: (k: string) => Promise.resolve(stores.delete(k)) };
  const handlers: Record<string, Handler> = {};
  const self = {
    location: { href: ROOT + 'sw.js' },
    addEventListener: (t: string, h: Handler) => (handlers[t] = h),
    skipWaiting: () => Promise.resolve(),
    clients: { claim: () => Promise.resolve() },
  };
  const fetch = vi.fn((r: string | { url: string }, _init?: RequestInit) => network(typeof r === 'string' ? r : r.url));
  new Function('self', 'caches', 'fetch', source)(self, caches, fetch);
  return {
    stores,
    fetch,
    run: async (type: string) => {
      let p: unknown;
      handlers[type]({ waitUntil: (x: unknown) => (p = x) });
      await p;
    },
    get: (url: string, mode = 'cors', method = 'GET') => {
      let p: Promise<Response> | null = null;
      handlers.fetch({ request: { url, mode, method }, respondWith: (x: Promise<Response>) => (p = x) });
      return p as Promise<Response> | null;
    },
  };
}

const online = (url: string) => Promise.resolve(new Response('rede ' + url.slice(ROOT.length)));
const offline = () => Promise.reject(new TypeError('sem internet'));
const saved = { 'bocha3d-v2': { [ROOT]: 'página salva', [ROOT + 'assets/jogo-abc.js']: 'jogo salvo' } };
const text = async (p: Promise<Response> | null) => (await p!).text();

afterEach(() => void vi.useRealTimers());

describe('service worker', () => {
  it('com internet, a página vem da rede mesmo havendo cópia', async () => {
    expect(await text(load(online, saved).get(ROOT, 'navigate'))).toBe('rede ');
  });

  it('sem internet, abre a cópia', async () => {
    const sw = load(offline, saved);
    expect(await text(sw.get(ROOT + '?x=1', 'navigate'))).toBe('página salva');
    expect(await text(sw.get(ROOT + 'assets/jogo-abc.js'))).toBe('jogo salvo');
  });

  it('rede parada: abre a cópia depois de 3 s e cancela o pedido', async () => {
    vi.useFakeTimers();
    const sw = load(() => new Promise(() => {}), saved);
    const p = sw.get(ROOT, 'navigate');
    await vi.advanceTimersByTimeAsync(3000);
    expect(await text(p)).toBe('página salva');
    expect(sw.fetch.mock.calls[0][1]!.signal!.aborted).toBe(true);
  });

  it('servidor com erro 5xx: abre a cópia', async () => {
    const sw = load(() => Promise.resolve(new Response('', { status: 503 })), saved);
    expect(await text(sw.get(ROOT, 'navigate'))).toBe('página salva');
  });

  it('arquivo de outra versão vai para a rede; o da versão não usa a rede', async () => {
    const sw = load(online, saved);
    expect(await text(sw.get(ROOT + 'assets/jogo-novo.js'))).toBe('rede assets/jogo-novo.js');
    sw.fetch.mockClear();
    await sw.get(ROOT + 'assets/jogo-abc.js');
    expect(sw.fetch).not.toHaveBeenCalled();
  });

  it('instala a versão inteira e apaga só os caches antigos do jogo', async () => {
    const sw = load(online, { 'bocha3d-v1': {}, 'outro-projeto-v1': {} });
    await sw.run('install');
    await sw.run('activate');
    expect([...sw.stores.keys()].sort()).toEqual(['bocha3d-v2', 'outro-projeto-v1']);
    expect(sw.stores.get('bocha3d-v2')!.size).toBe(2);
  });

  it('não interfere fora do jogo nem em outros métodos', () => {
    const sw = load(online, saved);
    expect(sw.get('https://exemplo.github.io/outro/', 'navigate')).toBeNull();
    expect(sw.get(ROOT + 'x', 'cors', 'POST')).toBeNull();
  });
});
