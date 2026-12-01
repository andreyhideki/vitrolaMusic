import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const send = vi.fn();
const api = vi.fn();
vi.mock('./api', () => ({ api: (...a: unknown[]) => api(...a), send: (...a: unknown[]) => send(...a) }));

import { retryDownloads, useLibrary } from './library';

const track = (id: number, downloadStatus: string) => ({ id, downloadStatus, title: `T${id}` }) as any;

beforeEach(() => {
  vi.useFakeTimers();
  send.mockReset();
  api.mockReset();
  useLibrary.getState().clear();
});
afterEach(() => {
  useLibrary.getState().clear();
  vi.useRealTimers();
});

describe('retryDownloads', () => {
  it('manda em lotes de 500 e junta as faixas enfileiradas no cache', async () => {
    send.mockImplementation(async (_m: string, _p: string, body: { trackIds: number[] }) => ({
      tracks: body.trackIds.map((id) => track(id, 'ready')),
    }));
    const ids = Array.from({ length: 1201 }, (_, i) => i + 1);
    const queued = await retryDownloads(ids);
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls.map((c) => c[2].trackIds.length)).toEqual([500, 500, 201]);
    expect(send.mock.calls.every((c) => c[0] === 'POST' && c[1] === '/tracks/retry')).toBe(true);
    expect(queued).toHaveLength(1201);
    expect(useLibrary.getState().byId['1201'].downloadStatus).toBe('ready');
  });

  it('sem ids não chama a API', async () => {
    expect(await retryDownloads([])).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it('propaga o erro da API (quem chama mostra o aviso)', async () => {
    send.mockRejectedValue(new Error('sem rede'));
    await expect(retryDownloads([1])).rejects.toThrow('sem rede');
  });
});

describe('acompanhamento do download (watchTrack via upsert)', () => {
  it('faixa pendente é consultada a cada ciclo até ficar pronta', async () => {
    api.mockResolvedValueOnce(track(1, 'downloading')).mockResolvedValueOnce(track(1, 'ready'));
    useLibrary.getState().upsert([track(1, 'pending')]);
    await vi.advanceTimersByTimeAsync(4000);
    expect(api).toHaveBeenCalledTimes(1);
    expect(useLibrary.getState().byId['1'].downloadStatus).toBe('downloading');
    await vi.advanceTimersByTimeAsync(4000);
    expect(useLibrary.getState().byId['1'].downloadStatus).toBe('ready');
    await vi.advanceTimersByTimeAsync(20000);
    expect(api).toHaveBeenCalledTimes(2); // parou
  });

  it('para de acompanhar em 404 (faixa apagada)', async () => {
    api.mockRejectedValue(Object.assign(new Error('Faixa não encontrada'), { status: 404 }));
    useLibrary.getState().upsert([track(2, 'pending')]);
    await vi.advanceTimersByTimeAsync(4000);
    expect(api).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(40000);
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('falha temporária (sem status 404) continua tentando', async () => {
    api.mockRejectedValueOnce(Object.assign(new Error('Erro 500'), { status: 500 })).mockResolvedValue(track(3, 'failed'));
    useLibrary.getState().upsert([track(3, 'pending')]);
    await vi.advanceTimersByTimeAsync(4000);
    await vi.advanceTimersByTimeAsync(4000);
    expect(api).toHaveBeenCalledTimes(2);
    expect(useLibrary.getState().byId['3'].downloadStatus).toBe('failed');
    await vi.advanceTimersByTimeAsync(20000);
    expect(api).toHaveBeenCalledTimes(2);
  });

  it('não abre duas observações para a mesma faixa', async () => {
    api.mockResolvedValue(track(4, 'ready'));
    useLibrary.getState().upsert([track(4, 'pending')]);
    useLibrary.getState().upsert([track(4, 'pending')]);
    await vi.advanceTimersByTimeAsync(4000);
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('faixas ready/failed não são observadas; clear() para o que estava em curso', async () => {
    useLibrary.getState().upsert([track(5, 'ready'), track(6, 'failed')]);
    await vi.advanceTimersByTimeAsync(10000);
    expect(api).not.toHaveBeenCalled();

    api.mockResolvedValue(track(7, 'downloading'));
    useLibrary.getState().upsert([track(7, 'pending')]);
    useLibrary.getState().clear();
    await vi.advanceTimersByTimeAsync(20000);
    expect(api).not.toHaveBeenCalled();
    expect(useLibrary.getState().byId).toEqual({});
  });

  it('retry de faixa com falha volta a ser observada', async () => {
    api.mockResolvedValue(track(8, 'ready'));
    useLibrary.getState().upsert([track(8, 'failed')]);
    useLibrary.getState().upsert([track(8, 'pending')]);
    await vi.advanceTimersByTimeAsync(4000);
    expect(useLibrary.getState().byId['8'].downloadStatus).toBe('ready');
  });
});
