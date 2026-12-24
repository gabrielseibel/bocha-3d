import '@fontsource/barlow/400.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import './style.css';
import charactersUrl from './assets/people.glb?url';
import { Sfx } from './audio/sfx';
import type { Game } from './game/game';
import { loadSettings, saveSettings } from './game/settings';
import { byId } from './ui/dom';
import { Screens } from './ui/screens';
import { offerTutorial } from './ui/tutorial';

// O menu abre só com este arquivo; o 3D chega em seguida, por trás. Quem toca
// em JOGAR antes disso vê a tela de carregamento e entra assim que der.

/** definido em tools/serviceWorker.ts */
declare const __SERVICE_WORKER__: boolean;

type Start = (game: Game) => void;

const settings = loadSettings();
const canvas = byId<HTMLCanvasElement>('gl');
const loadingText = document.querySelector('.loading-text')!;
const sfx = new Sfx();
let game: Game | null = null;
let failure: string | null = null;
let pending: Start | null = null;

// áudio só pode começar após um gesto do usuário
const unlock = () => {
  sfx.unlock();
  sfx.setVolume(settings.volume);
  sfx.setMuted(settings.muted);
};
window.addEventListener('pointerdown', unlock, { capture: true });
window.addEventListener('keydown', unlock, { capture: true });

function whenReady(start: Start): void {
  if (game) {
    start(game);
    return;
  }
  pending = start;
  document.getElementById('tutorial-offer')?.remove();
  loadingText.textContent = failure ?? 'Preparando a cancha…';
  screens.open('loading');
}

const noop = () => {};
const screens = new Screens(settings, {
  play: () => whenReady((g) => g.startMatch(settings.mode)),
  training: () => whenReady((g) => g.startMatch('training')),
  tutorial: () => whenReady((g) => g.startTutorial()),
  // o jogo aplica cancha e qualidade quando fica pronto
  settingChanged: () => {
    saveSettings(settings);
    sfx.setVolume(settings.volume);
    sfx.setMuted(settings.muted);
  },
  click: () => sfx.click(),
  resume: noop,
  restart: noop,
  toMenu: noop,
  roundContinue: noop,
  again: noop,
});

function fail(text: string, retry: boolean): void {
  failure = text;
  loadingText.textContent = text;
  byId('btn-retry').hidden = !retry;
  document.getElementById('tutorial-offer')?.remove();
  screens.open('loading');
}

async function load(): Promise<void> {
  // baixa os personagens junto com o código do jogo (mesmo modo do GLTFLoader, para reaproveitar)
  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'fetch';
  link.crossOrigin = 'anonymous';
  link.href = charactersUrl;
  document.head.appendChild(link);

  let boot: typeof import('./boot');
  try {
    boot = await import('./boot');
  } catch (err) {
    console.error(err);
    fail('Não foi possível baixar o jogo. Confira a conexão.', true);
    return;
  }
  let g: Game;
  try {
    g = await boot.loadGame(canvas, settings, screens, sfx, charactersUrl);
  } catch (err) {
    console.error(err);
    fail('Não foi possível iniciar o 3D neste navegador (WebGL indisponível).', false);
    return;
  }
  game = g;
  g.start();
  pending?.(g);
  pending = null;
  // a placa do placar 3D é desenhada em canvas: redesenha quando as fontes carregarem
  void document.fonts?.ready.then(() => g.refreshPlaque());
  // acesso para testes no navegador: fora do site publicado (para testar um build: vite build --mode teste)
  if (import.meta.env.MODE !== 'production') (window as unknown as { __bocha: unknown }).__bocha = g.debugApi();
  if (import.meta.env.PROD) void offlineMode().catch((err) => console.warn('jogo sem modo offline', err));
}

/** chamado com o jogo já aberto, para não disputar a rede; quase tudo já está no cache do navegador */
async function offlineMode(): Promise<void> {
  const sw = navigator.serviceWorker;
  if (!sw) return;
  const installed = await sw.getRegistration('./');
  // sem pedir, o navegador pode demorar a notar um sw.js novo (inclusive o que desliga tudo)
  if (installed) await installed.update();
  else if (__SERVICE_WORKER__) await sw.register('./sw.js');
}

byId('btn-retry').addEventListener('click', () => location.reload());
byId('screen-loading').hidden = true;
screens.open('menu');
offerTutorial(
  () => whenReady((g) => g.startTutorial()),
  () => sfx.click(),
);
// deixa o menu ser pintado antes de começar o trabalho pesado
requestAnimationFrame(() => setTimeout(() => void load(), 0));
