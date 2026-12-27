import { beforeEach, describe, expect, it, vi } from 'vitest';

/** `<audio>` mínimo: só o que o player usa ao carregar uma faixa. */
class FakeAudio {
  static all: FakeAudio[] = [];
  private attrs = new Map<string, string>();
  preload = '';
  volume = 1;
  currentTime = 0;
  duration = NaN;
  paused = true;
  constructor() {
    FakeAudio.all.push(this);
  }
  get src() {
    return this.attrs.get('src') ?? '';
  }
  set src(v: string) {
    this.attrs.set('src', v);
  }
  getAttribute(name: string) {
    return this.attrs.get(name) ?? null;
  }
  removeAttribute(name: string) {
    this.attrs.delete(name);
  }
  load() {}
  addEventListener() {}
  removeEventListener() {}
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
}

vi.mock('../api', () => ({ send: vi.fn(async () => ({})) }));
vi.stubGlobal('Audio', FakeAudio);
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
// `usePlayerAudio` só liga a configuração e os eventos: no teste, os efeitos rodam na hora.
vi.mock('react', async (original) => ({ ...(await original<object>()), useEffect: (fn: () => void) => void fn() }));

const { playerControls, usePlayerAudio } = await import('./usePlayerAudio');
const { usePlayback } = await import('./playback');
const { usePlayerStore } = await import('./store');

let pending: Record<string, { resolve: (url: string) => void; reject: (e: Error) => void }>;
const sources = () => FakeAudio.all.map((a) => a.src).filter(Boolean);

beforeEach(() => {
  pending = {};
  playerControls.reset();
  usePlayerAudio({
    isReady: () => true,
    streamUrl: (id) => new Promise((resolve, reject) => (pending[id] = { resolve, reject })),
  });
});

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('faixa que ainda está chegando', () => {
  it('mostra o carregamento, toca quando chega e adianta a próxima', async () => {
    void playerControls.playFrom(['1', '2', '3'], 1);
    await tick(300);
    expect(usePlayback.getState().loading).toBe(true);
    expect(pending['3']).toBeUndefined();

    pending['2'].resolve('/dois');
    await tick();
    expect(usePlayback.getState().loading).toBe(false);
    expect(sources()).toContain('/dois');
    expect(pending['3']).toBeDefined();
  });

  it('descarta a resposta de uma faixa trocada enquanto carregava', async () => {
    void playerControls.playFrom(['1', '2'], 0);
    await tick();
    void playerControls.playFrom(['1', '2'], 1);
    await tick();
    pending['1'].resolve('/um');
    pending['2'].resolve('/dois');
    await tick();
    expect(sources()).toContain('/dois');
    expect(sources()).not.toContain('/um');
  });

  it('para depois de 3 falhas seguidas, sem pular a fila inteira', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    void playerControls.playFrom(['1', '2', '3', '4', '5'], 0);
    for (const id of ['1', '2', '3']) {
      await tick();
      pending[id].reject(new Error('403'));
    }
    await tick();
    expect(pending['4']).toBeUndefined();
    expect(usePlayerStore.getState().currentTrackId).toBe('3');
    expect(usePlayback.getState().loading).toBe(false);
  });
});
