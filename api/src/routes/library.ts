import { Router } from 'express';
import fsp from 'node:fs/promises';
import path from 'node:path';
import * as repo from '../repo.js';
import { mediaUsage } from '../services/cleanup.js';
import { clearDownloadQueue } from '../services/downloader.js';
import { HttpError } from '../http.js';
import { resolveTrackFile } from '../settings.js';

export const libraryRouter = Router();

libraryRouter.get('/genres', (_req, res) => {
  res.json(repo.getGenres());
});

libraryRouter.get('/usage', (_req, res) => {
  res.json(mediaUsage());
});

libraryRouter.get('/', (req, res) => {
  const genreId = req.query.genre ? Number(req.query.genre) : undefined;
  res.json({
    albums: repo.listLibraryAlbums(genreId),
    tracks: repo.listLibraryTracks(genreId),
  });
});

// Apaga todas as playlists e músicas (registros e arquivos). Exige { confirm: true }.
libraryRouter.post('/wipe', async (req, res) => {
  if (req.body?.confirm !== true) throw new HttpError(400, 'Confirmação ausente');
  clearDownloadQueue();
  const { filePaths, playlists, tracks } = repo.deleteAllLibrary();
  const safe = filePaths.map(resolveTrackFile).filter((p): p is string => !!p);
  const results = await Promise.allSettled(safe.map((p) => fsp.rm(p, { force: true })));
  results.forEach((r, i) => {
    if (r.status === 'rejected') console.error(`[wipe] não foi possível apagar ${path.basename(safe[i])}:`, r.reason);
  });
  res.json({ playlists, tracks });
});

libraryRouter.get('/search', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q) {
    res.json({ tracks: [] });
    return;
  }
  res.json({ tracks: repo.searchLocal(q, 20).tracks });
});
