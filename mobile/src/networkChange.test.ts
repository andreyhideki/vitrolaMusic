import { afterEach, describe, expect, it, vi } from 'vitest';

const getNetworkType = vi.fn(async () => ({ type: 'wifi' }));
vi.mock('./native', () => ({ Vitrola: { getNetworkType } }));
vi.mock('../../frontend/src/downloadPause', () => ({ refreshDownloadPause: vi.fn() }));
const { NetworkRetry, startNetworkRetry } = await import('./networkChange');

describe('NetworkRetry (troca de rede durante a pausa do YouTube)', () => {
  it('testa a rede nova uma vez só, mesmo com a conexão oscilando', () => {
    const r = new NetworkRetry();
    expect([r.check(100, 'wifi'), r.check(100, 'wifi'), r.check(100, 'wifi')]).toEqual([false, false, false]);
    expect(r.check(100, 'none')).toBe(false);
    expect(r.check(100, 'cellular')).toBe(false); // acabou de conectar
    expect(r.check(100, 'cellular')).toBe(true);
    // A rede nova também está limitada (pausa nova): não insiste em nenhuma das duas.
    const later = (['cellular', 'cellular', 'wifi', 'wifi', 'none', 'cellular', 'cellular'] as const).map((n) => r.check(200, n));
    expect(later).not.toContain(true);
  });

  it('a mesma rede que cai e volta não gera teste', () => {
    const r = new NetworkRetry();
    const seen = (['wifi', 'wifi', 'none', 'none', 'wifi', 'wifi'] as const).map((n) => r.check(100, n));
    expect(seen).not.toContain(true);
  });
});

describe('startNetworkRetry', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('solta a fila ao trocar de rede, lembra a rede após reabrir e esquece quando libera', async () => {
    vi.useFakeTimers();
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) });
    let until: number | null = 100;
    let probing = true;
    const resumeNow = vi.fn(() => void (until = null));
    const server = { pausedUntil: () => until, isProbing: () => probing, resumeNow };

    startNetworkRetry(server);
    await vi.advanceTimersByTimeAsync(9000);
    expect(resumeNow).not.toHaveBeenCalled();

    // App reaberto já nos dados móveis: sabe que o limite era no Wi-Fi.
    vi.clearAllTimers();
    getNetworkType.mockResolvedValue({ type: 'cellular' });
    startNetworkRetry(server);
    await vi.advanceTimersByTimeAsync(9000);
    expect(resumeNow).toHaveBeenCalledTimes(1);

    probing = false; // baixou
    getNetworkType.mockClear();
    await vi.advanceTimersByTimeAsync(3000);
    expect(JSON.parse([...saved.values()][0]).networks).toEqual([]);
    expect(getNetworkType).not.toHaveBeenCalled(); // sem pausa, não consulta o Android
  });
});
