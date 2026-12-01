import { create } from 'zustand';
import { api, send, TrackDto } from './api';

interface LibraryState {
  byId: Record<string, TrackDto>;
  upsert: (tracks: TrackDto[]) => void;
  /** Esquece todas as faixas e para de acompanhar os downloads (após apagar a biblioteca). */
  clear: () => void;
}

const POLL_MS = 4000;
const watching = new Set<string>();

/** Cache das faixas conhecidas pela interface. Mantém o status de download atualizado. */
export const useLibrary = create<LibraryState>()((set) => ({
  byId: {},
  upsert: (tracks) => {
    if (tracks.length === 0) return;
    set((s) => {
      const byId = { ...s.byId };
      for (const t of tracks) byId[String(t.id)] = t;
      return { byId };
    });
    for (const t of tracks) {
      if (t.downloadStatus !== 'ready' && t.downloadStatus !== 'failed') {
        watchTrack(String(t.id));
      }
    }
  },
  clear: () => {
    watching.clear();
    set({ byId: {} });
  },
}));

function watchTrack(id: string): void {
  if (watching.has(id)) return;
  watching.add(id);

  const tick = async () => {
    if (!watching.has(id)) return; // cache limpo: parou de acompanhar
    try {
      const t = await api<TrackDto>(`/tracks/${id}`);
      useLibrary.getState().upsert([t]);
      if (t.downloadStatus === 'ready' || t.downloadStatus === 'failed') {
        watching.delete(id);
        return;
      }
    } catch (e) {
      if ((e as { status?: number }).status === 404) {
        watching.delete(id); // faixa apagada: não adianta continuar perguntando
        return;
      }
      // falha temporária: tenta de novo no próximo ciclo
    }
    setTimeout(tick, POLL_MS);
  };

  setTimeout(tick, POLL_MS);
}

/** Tenta baixar de novo, em lote, as faixas com falha ou sem arquivo. Devolve as enfileiradas. */
export async function retryDownloads(ids: number[]): Promise<TrackDto[]> {
  const queued: TrackDto[] = [];
  for (let i = 0; i < ids.length; i += 500) {
    const { tracks } = await send<{ tracks: TrackDto[] }>('POST', '/tracks/retry', { trackIds: ids.slice(i, i + 500) });
    queued.push(...tracks);
  }
  useLibrary.getState().upsert(queued);
  return queued;
}

export async function retryDownload(id: number): Promise<void> {
  const t = await api<TrackDto>(`/tracks/${id}/download`, { method: 'POST' });
  useLibrary.getState().upsert([t]);
}
