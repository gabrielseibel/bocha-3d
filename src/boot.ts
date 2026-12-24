import { Game } from './game/game';
import { CharacterKit } from './render/characters';
import type { Settings } from './game/settings';
import type { Sfx } from './audio/sfx';
import type { Screens } from './ui/screens';

// Parte pesada (Three.js, cancha, torcida): baixada depois que o menu aparece.

export async function loadGame(canvas: HTMLCanvasElement, settings: Settings, screens: Screens, sfx: Sfx, charactersUrl: string): Promise<Game> {
  let kit: CharacterKit | null = null;
  try {
    kit = await CharacterKit.load(charactersUrl);
  } catch (err) {
    console.warn('personagens não carregaram; usando bonecos simples', err);
  }
  const game = new Game(canvas, settings, screens, sfx, kit);
  await game.prepare();
  return game;
}
