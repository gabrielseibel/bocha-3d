import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiClient } from '../src/ai/client';
import { BOLIM, DEFAULT_COURT } from '../src/config';
import { World } from '../src/physics/world';
import { withStallTimeout } from '../src/util/stall';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('withStallTimeout', () => {
  it('rejeita quando a carga para de avançar', async () => {
    const p = withStallTimeout(() => new Promise<never>(() => {}), 1000);
    const check = expect(p).rejects.toThrow('sem progresso');
    await vi.advanceTimersByTimeAsync(1000);
    await check;
  });

  it('não interrompe carga lenta que continua avançando', async () => {
    const p = withStallTimeout((progress) => {
      return new Promise<string>((resolve) => {
        for (let t = 800; t <= 4000; t += 800) setTimeout(progress, t);
        setTimeout(() => resolve('ok'), 4500);
      });
    }, 1000);
    await vi.advanceTimersByTimeAsync(4500);
    await expect(p).resolves.toBe('ok');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('repassa o erro da carga', async () => {
    await expect(withStallTimeout(() => Promise.reject(new Error('404')), 1000)).rejects.toThrow('404');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('AiClient com worker que não responde', () => {
  const terminate = vi.fn();
  const request = () => {
    const w = new World(DEFAULT_COURT);
    w.addBody('bolim', null, 0, BOLIM.r, -17);
    return { kind: 'ball', world: w.toData(), team: 'red', difficulty: 'easy', seed: 1 } as const;
  };

  beforeEach(() => {
    terminate.mockClear();
    vi.stubGlobal(
      'Worker',
      class {
        postMessage(): void {}
        terminate = terminate;
      },
    );
  });

  it('calcula a jogada na thread principal depois do limite', async () => {
    const plan = new AiClient().plan(request());
    await vi.advanceTimersByTimeAsync(5000);
    expect((await plan).aim.power).toBeGreaterThan(0);
    expect(terminate).toHaveBeenCalledOnce();
  });

  it('pedido cancelado não derruba o worker', async () => {
    const ai = new AiClient();
    void ai.plan(request());
    ai.cancelAll();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(terminate).not.toHaveBeenCalled();
  });
});
