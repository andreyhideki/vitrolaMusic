/**
 * "API" local do APK: os mesmos routers e serviços de `api/src`, montados como em
 * `api/src/index.ts`, mas atendidos sem servidor HTTP (ver `installLocalFetch`).
 *
 * Só deve ser importado depois do `bootstrap()`: `api/src/config.ts` e `db.ts` leem
 * `process.env` e abrem o banco no momento do import.
 */
import { createApp } from '../shims/express';
import { authRouter } from './auth';
import { searchRouter } from '../../../api/src/routes/search';
import { importRouter } from '../../../api/src/routes/import';
import { tracksRouter } from '../../../api/src/routes/tracks';
import { playlistsRouter } from '../../../api/src/routes/playlists';
import { libraryRouter } from '../../../api/src/routes/library';
import { settingsRouter } from '../../../api/src/routes/settings';
import { previewRouter } from '../../../api/src/routes/preview';
import { playsRouter } from '../../../api/src/routes/plays';
import { analyticsRouter } from '../../../api/src/routes/analytics';
import { downloadsRouter } from '../../../api/src/routes/downloads';
import { catalogRouter } from '../../../api/src/routes/catalog';
import { downloadNow, isPausedTrack, resumeDownloads, resumeNow } from '../../../api/src/services/downloader';
import { PAUSED_MESSAGE, isProbing, pausedUntil } from '../../../api/src/services/downloadPause';
import { analyzeMissingLoudness } from '../../../api/src/services/loudness';
import { holdPartial, partialAudio, releasePartial } from '../../../api/src/services/external';
import { startCleanupScheduler } from './cleanup';
import * as repo from '../../../api/src/repo';
import { db } from '../../../api/src/db';
import { resolveTrackFile } from '../../../api/src/settings';
import { partialFileUrl, playableFileUrl } from '../shims/paths';
import { usePlayerStore } from '../../../frontend/src/player/store';
import type { RouterImpl } from '../shims/express';

const app = createApp();
// Mesma ordem de `api/src/index.ts`. Os tipos são os do Express real (para o tsc);
// no build, `express` é o adaptador local.
const mount = (prefix: string, router: unknown) => app.use(prefix, router as RouterImpl);
mount('/api/auth', authRouter);
mount('/api/search', searchRouter);
mount('/api/import', importRouter);
mount('/api/tracks', tracksRouter);
mount('/api/playlists', playlistsRouter);
mount('/api/library', libraryRouter);
mount('/api/settings', settingsRouter);
mount('/api/preview', previewRouter);
mount('/api/plays', playsRouter);
mount('/api/analytics', analyticsRouter);
mount('/api/downloads', downloadsRouter);
mount('/api', catalogRouter);

/** Faz `fetch('/api/...')` do frontend ir para os routers locais; o resto segue normal. */
export function installLocalFetch(): void {
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = url.startsWith(location.origin) ? url.slice(location.origin.length) : url;
    if (path === '/api' || path.startsWith('/api/') || path.startsWith('/api?')) {
      return app.handle(path, init);
    }
    return original(input, init);
  };
}

/** Mesmas tarefas que a API roda no `app.listen` de `api/src/index.ts`. */
export function startBackgroundTasks(): void {
  resumeDownloads();
  startCleanupScheduler();
  void analyzeMissingLoudness();
}

/** Dados mínimos para começar a tocar (~4 s de áudio): menos que isso, começaria e pararia logo. */
const MIN_START_BYTES = 64 * 1024;
const PARTIAL_POLL_MS = 200;
/** Quantos áudios originais ficam guardados para o player (a atual, a próxima e uma folga). */
const MAX_HELD = 4;
const held: number[] = [];

function hold(id: number): void {
  holdPartial(id);
  const at = held.indexOf(id);
  if (at >= 0) held.splice(at, 1);
  held.push(id);
  const current = Number(usePlayerStore.getState().currentTrackId);
  while (held.length > MAX_HELD) {
    const old = held.find((h) => h !== current && h !== id)!;
    held.splice(held.indexOf(old), 1);
    void releasePartial(old);
  }
}

/**
 * Toca uma faixa que ainda não está no aparelho: baixa agora e devolve a URL do arquivo em
 * download assim que houver o suficiente para começar. A URL direta do YouTube não serve para o
 * `<audio>`: parte dos links só libera o começo e responde 403 ao pedido do arquivo inteiro.
 */
async function playWhileDownloading(id: number): Promise<string> {
  const started = Date.now();
  hold(id);
  downloadNow(id);
  for (;;) {
    const row = repo.getTrackFile(id);
    if (!row) throw new Error('Faixa não encontrada');
    // Pronta (ex.: veio da pasta de importação) ou terminou enquanto esperava.
    const filePath = row.download_status === 'ready' ? resolveTrackFile(row.file_path) : null;
    if (filePath) return playableFileUrl(filePath);
    if (isPausedTrack(id)) throw new Error(PAUSED_MESSAGE);
    if (row.download_status === 'failed') throw new Error('Não foi possível baixar esta música');

    const partial = partialAudio.get(id);
    if (partial && partial.downloaded >= Math.min(MIN_START_BYTES, partial.total)) {
      console.log(`Faixa #${id}: tocando durante o download após ${((Date.now() - started) / 1000).toFixed(1)}s (${partial.downloaded}/${partial.total} bytes)`);
      return partialFileUrl(partial.file, partial.total);
    }
    await new Promise((resolve) => setTimeout(resolve, PARTIAL_POLL_MS));
  }
}

/**
 * URL de áudio para o `<audio>` (ver `frontend/src/platform.ts`):
 * faixa baixada → arquivo local; ainda não baixada → arquivo em download.
 */
export async function resolveStreamUrl(trackId: string, apiUrl: string): Promise<string> {
  const id = Number(trackId);
  if (apiUrl.endsWith('/stream-url')) {
    return playWhileDownloading(id);
  }
  const file = repo.getTrackFile(id);
  const filePath = file?.download_status === 'ready' ? resolveTrackFile(file.file_path) : null;
  if (!filePath) throw new Error('Esta música ainda não foi baixada');
  return playableFileUrl(filePath);
}

// Usadas por `networkChange.ts` (troca de rede durante a pausa do YouTube).
export { isProbing, pausedUntil, resumeNow };

/**
 * Quantas faixas estão na fila ou baixando (enquanto houver, o app fica vivo em segundo plano).
 * Com os downloads pausados pelo YouTube a fila não conta: seria até 1 h de bateria à toa.
 */
export function pendingDownloads(): number {
  const statuses = pausedUntil() ? "'downloading'" : "'pending', 'downloading'";
  const r = db.prepare(`SELECT COUNT(*) AS c FROM tracks WHERE download_status IN (${statuses})`).get() as { c: number };
  return r.c;
}

export function hasActiveDownloads(): boolean {
  return pendingDownloads() > 0;
}
