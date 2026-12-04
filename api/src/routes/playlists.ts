import fsp from 'node:fs/promises';
import { Router } from 'express';
import * as repo from '../repo.js';
import { HttpError, idList, parseId, requireString } from '../http.js';
import { resolveTrackFile } from '../settings.js';
import { exportPlaylists, importPlaylists } from '../services/playlistFile.js';

export const playlistsRouter = Router();

function ensurePlaylist(id: number): void {
  if (!repo.playlistExists(id)) throw new HttpError(404, 'Playlist não encontrada');
}

playlistsRouter.get('/', (_req, res) => {
  res.json(repo.listPlaylists());
});

playlistsRouter.post('/', (req, res) => {
  const name = requireString(req.body?.name, 'name', 100);
  const description = typeof req.body?.description === 'string' ? req.body.description.slice(0, 500) : null;
  const id = repo.createPlaylist(name, description);
  res.status(201).json(repo.getPlaylist(id));
});

// Arquivo de playlists (antes de "/:id"): todas as playlists num JSON, para outro aparelho.
playlistsRouter.get('/export', (_req, res) => {
  res.json(exportPlaylists());
});

playlistsRouter.post('/import', (req, res) => {
  res.json(importPlaylists(req.body));
});

playlistsRouter.get('/:id', (req, res) => {
  const playlist = repo.getPlaylist(parseId(req.params.id));
  if (!playlist) throw new HttpError(404, 'Playlist não encontrada');
  res.json(playlist);
});

playlistsRouter.post('/:id/played', (req, res) => {
  const id = parseId(req.params.id);
  ensurePlaylist(id);
  repo.markPlaylistPlayed(id);
  res.status(204).end();
});

playlistsRouter.get('/:id/suggestions', (req, res) => {
  const id = parseId(req.params.id);
  ensurePlaylist(id);
  const limit = Math.min(Math.max(Number(req.query.limit) || 5, 1), 20);
  // Já mostradas ("outras sugestões"): ids separados por vírgula. Ids inválidos são ignorados.
  const exclude = String(req.query.exclude ?? '')
    .split(',')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(-500);
  res.json(repo.playlistSuggestions(id, limit, exclude));
});

playlistsRouter.patch('/:id', (req, res) => {
  const id = parseId(req.params.id);
  ensurePlaylist(id);
  const name = req.body?.name !== undefined ? requireString(req.body.name, 'name', 100) : undefined;
  const description = typeof req.body?.description === 'string' ? req.body.description.slice(0, 500) : undefined;
  repo.updatePlaylist(id, { name, description });
  res.json(repo.getPlaylist(id));
});

// `?tracks=1` também apaga as faixas da playlist (registros e arquivos).
playlistsRouter.delete('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  ensurePlaylist(id);
  if (req.query.tracks === '1') {
    const { filePaths } = repo.deletePlaylistWithTracks(id);
    const safe = filePaths.map(resolveTrackFile).filter((p): p is string => !!p);
    await Promise.all(safe.map((p) => fsp.rm(p, { force: true })));
  } else {
    repo.deletePlaylist(id);
  }
  res.status(204).end();
});

playlistsRouter.post('/:id/tracks', (req, res) => {
  const id = parseId(req.params.id);
  ensurePlaylist(id);
  repo.addTracks(id, idList(req.body?.trackIds, 'trackIds'));
  res.status(201).json(repo.getPlaylist(id));
});

playlistsRouter.delete('/:id/entries/:entryId', (req, res) => {
  const id = parseId(req.params.id);
  ensurePlaylist(id);
  if (!repo.removeEntry(id, parseId(req.params.entryId))) throw new HttpError(404, 'Item não encontrado');
  res.json(repo.getPlaylist(id));
});

playlistsRouter.patch('/:id/order', (req, res) => {
  const id = parseId(req.params.id);
  ensurePlaylist(id);
  repo.reorderEntries(id, idList(req.body?.entryIds, 'entryIds'));
  res.json(repo.getPlaylist(id));
});
