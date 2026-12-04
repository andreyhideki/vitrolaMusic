/**
 * Arquivo de playlists: um JSON com todas as playlists, para levar de um aparelho a outro
 * (exportar/importar) e, depois, para a sincronização pela conta Google.
 *
 * Cada playlist é identificada pelo `uid` (vale em qualquer aparelho) e as faixas pelo
 * `extId` do catálogo. O arquivo leva também nome, artista e álbum de cada faixa, para o
 * aparelho que importa cadastrar as faixas sem consultar o catálogo uma a uma; os detalhes
 * do álbum (gênero, ano, número da faixa) chegam depois, em segundo plano. As músicas não
 * vão no arquivo: o aparelho que importa as baixa pela fila normal.
 *
 * As playlists excluídas vão em `deletedPlaylists` (`uid` + data), para a exclusão chegar aos
 * outros aparelhos em vez de a cópia deles trazer a playlist de volta. Arquivos sem esse campo
 * (exportados antes dele) continuam válidos.
 */
import * as repo from '../repo.js';
import { HttpError } from '../http.js';
import { enqueueDownload } from './downloader.js';
import { completeAlbums } from './importer.js';

export const PLAYLIST_FILE_FORMAT = 'vitrola-playlists';
export const PLAYLIST_FILE_VERSION = 1;

const MAX_PLAYLISTS = 2000;
const MAX_TRACKS_PER_PLAYLIST = 5000;
const MAX_DELETED = 20000;

export interface PlaylistFileTrack {
  extId: string;
  title: string;
  durationSeconds: number | null;
  artist: { extId: string | null; name: string };
  album: { extId: string | null; title: string; coverUrl: string | null };
}

export interface PlaylistFilePlaylist {
  uid: string;
  name: string;
  description: string | null;
  /** Playlist importada do catálogo (`catalog:playlist:<id>`). */
  extId: string | null;
  createdAt: string;
  updatedAt: string;
  tracks: PlaylistFileTrack[];
}

export interface PlaylistFileDeleted {
  uid: string;
  deletedAt: string;
}

export interface PlaylistFile {
  format: typeof PLAYLIST_FILE_FORMAT;
  version: number;
  exportedAt: string;
  playlists: PlaylistFilePlaylist[];
  deletedPlaylists: PlaylistFileDeleted[];
}

export interface PlaylistImportResult {
  /** Playlists que não existiam neste aparelho. */
  created: number;
  /** Playlists que existiam e estavam mais antigas que as do arquivo. */
  updated: number;
  /** Playlists iguais ou mais novas neste aparelho (ficam como estão). */
  unchanged: number;
  /** Playlists excluídas em outro aparelho e apagadas neste. */
  deleted: number;
  /** Faixas que ainda não estavam baixadas e entraram na fila. */
  queued: number;
  /** Faixas sem identificador do catálogo (não dá para baixar em outro aparelho). */
  skipped: number;
}

// O SQLite guarda datas como "AAAA-MM-DD HH:MM:SS" (UTC); o arquivo usa ISO 8601.
const toIso = (sqlite: string): string => `${sqlite.replace(' ', 'T')}Z`;
const toSqlite = (iso: string): string => new Date(iso).toISOString().slice(0, 19).replace('T', ' ');

export function exportPlaylists(): PlaylistFile {
  const { playlists, tracks } = repo.playlistsForFile();
  const byPlaylist = new Map<number, PlaylistFileTrack[]>();
  for (const t of tracks) {
    // Sem identificador do catálogo, outro aparelho não teria como baixar a faixa.
    if (!t.ext_id) continue;
    const list = byPlaylist.get(t.playlist_id) ?? [];
    list.push({
      extId: t.ext_id,
      title: t.title,
      durationSeconds: t.duration_seconds,
      artist: { extId: t.artist_ext_id, name: t.artist_name },
      album: { extId: t.album_ext_id, title: t.album_title, coverUrl: t.cover_url },
    });
    byPlaylist.set(t.playlist_id, list);
  }
  return {
    format: PLAYLIST_FILE_FORMAT,
    version: PLAYLIST_FILE_VERSION,
    exportedAt: new Date().toISOString(),
    playlists: playlists.map((p) => ({
      uid: p.uid,
      name: p.name,
      description: p.description,
      extId: p.ext_id,
      createdAt: toIso(p.created_at),
      updatedAt: toIso(p.updated_at),
      tracks: byPlaylist.get(p.id) ?? [],
    })),
    deletedPlaylists: repo.deletedPlaylists().map((d) => ({ uid: d.uid, deletedAt: toIso(d.deleted_at) })),
  };
}

/**
 * Importa o arquivo neste aparelho. Para cada playlist do arquivo: se não existe aqui (pelo
 * `uid` ou, nas do catálogo, pelo `extId`), cria; se existe e a do arquivo é mais nova
 * (`updatedAt`), substitui nome, descrição e faixas; senão, deixa como está. As faixas que
 * faltam são cadastradas e entram na fila de downloads.
 *
 * Exclusões: a playlist excluída em outro aparelho é apagada aqui se não foi alterada depois
 * da exclusão (vence a data mais recente, como na edição); e uma playlist do arquivo que foi
 * excluída aqui depois da última alteração dela não volta.
 */
export function importPlaylists(input: unknown): PlaylistImportResult {
  const file = parsePlaylistFile(input);
  const result: PlaylistImportResult = { created: 0, updated: 0, unchanged: 0, deleted: 0, queued: 0, skipped: 0 };
  const albums = new Set<string>();
  const toDownload = new Set<number>();

  // Exclusões primeiro: pelo uid só (uma playlist do catálogo excluída e importada de novo
  // ganha outro uid, e essa não deve ser apagada).
  for (const d of file.deletedPlaylists) {
    const deletedAt = toSqlite(d.deletedAt);
    const local = repo.findPlaylistForFile(d.uid, null);
    if (!local) {
      repo.recordDeletedPlaylist(d.uid, deletedAt);
    } else if (local.updated_at <= deletedAt) {
      repo.deletePlaylist(local.id, deletedAt);
      result.deleted++;
    }
    // Alterada aqui depois da exclusão: fica, e a exclusão não é guardada.
  }

  for (const p of file.playlists) {
    const deletedAt = repo.deletedPlaylistAt(p.uid);
    if (deletedAt !== null) {
      if (toSqlite(p.updatedAt) <= deletedAt) {
        result.unchanged++;
        continue;
      }
      // Alterada no outro aparelho depois da exclusão: volta.
      repo.forgetDeletedPlaylist(p.uid);
    }
    const local = repo.findPlaylistForFile(p.uid, p.extId);
    if (local && toSqlite(p.updatedAt) <= local.updated_at) {
      result.unchanged++;
      continue;
    }

    const trackIds: number[] = [];
    for (const t of p.tracks) {
      const id = ensureTrack(t, albums);
      if (id === null) {
        result.skipped++;
        continue;
      }
      trackIds.push(id);
      toDownload.add(id);
    }

    repo.writePlaylistFromFile(
      local?.id ?? null,
      {
        uid: p.uid,
        name: p.name,
        description: p.description,
        extId: p.extId,
        createdAt: toSqlite(p.createdAt),
        updatedAt: toSqlite(p.updatedAt),
      },
      trackIds,
    );
    if (local) result.updated++;
    else result.created++;
  }

  for (const id of toDownload) {
    const before = repo.getTrackFile(id);
    if (before && before.download_status !== 'ready') result.queued++;
    enqueueDownload(id);
  }
  // Gênero, ano e número das faixas dos álbuns novos chegam do catálogo em segundo plano.
  void completeAlbums([...albums]);
  return result;
}

/** Acha a faixa pelo identificador do catálogo ou cadastra (artista, álbum e faixa). */
function ensureTrack(t: PlaylistFileTrack, albums: Set<string>): number | null {
  const existing = repo.findTrackIdByExtId(t.extId);
  if (existing !== null) return existing;
  // Só faixas do catálogo: é por elas que a fila acha o áudio e o catálogo completa o álbum.
  if (!t.extId.startsWith('catalog:track:') || !t.album.extId?.startsWith('catalog:album:')) return null;

  const artistId = repo.upsertArtist(t.artist.extId ?? `file:artist:${t.artist.name}`, t.artist.name, null);
  const albumId = repo.ensureAlbum(t.album.extId, { title: t.album.title, artistId, coverUrl: t.album.coverUrl });
  const catalogAlbum = /^catalog:album:(.+)$/.exec(t.album.extId);
  if (catalogAlbum) albums.add(catalogAlbum[1]);
  return repo.upsertTrack(t.extId, {
    title: t.title,
    albumId,
    artistId,
    durationSeconds: t.durationSeconds,
    trackNumber: null,
  });
}

// ---------- validação ----------

function bad(message: string): never {
  throw new HttpError(400, `Arquivo de playlists inválido: ${message}`);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function text(v: unknown, field: string, max: number): string {
  if (typeof v !== 'string' || !v.trim()) bad(`"${field}" ausente`);
  return v.trim().slice(0, max);
}

function optText(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}

/** Capa vai para um <img>: só endereços http(s). */
function httpUrl(v: unknown): string | null {
  const url = optText(v, 1000);
  return url && /^https?:\/\//i.test(url) ? url : null;
}

function date(v: unknown, field: string): string {
  if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) bad(`"${field}" não é uma data`);
  return new Date(v).toISOString();
}

export function parsePlaylistFile(input: unknown): PlaylistFile {
  if (!isObject(input) || input.format !== PLAYLIST_FILE_FORMAT) bad('não é um arquivo de playlists do Vitrola');
  if (typeof input.version !== 'number' || input.version > PLAYLIST_FILE_VERSION) {
    bad('versão mais nova que este app; atualize o Vitrola');
  }
  if (!Array.isArray(input.playlists) || input.playlists.length > MAX_PLAYLISTS) bad('lista de playlists');
  const rawDeleted = input.deletedPlaylists ?? [];
  if (!Array.isArray(rawDeleted) || rawDeleted.length > MAX_DELETED) bad('lista de playlists excluídas');

  const uids = new Set<string>();
  const playlists = input.playlists.map((raw, i): PlaylistFilePlaylist => {
    if (!isObject(raw)) bad(`playlist ${i + 1}`);
    const uid = text(raw.uid, 'uid', 64);
    if (uids.has(uid)) bad(`playlist repetida (${uid})`);
    uids.add(uid);
    if (!Array.isArray(raw.tracks) || raw.tracks.length > MAX_TRACKS_PER_PLAYLIST) bad(`faixas da playlist ${i + 1}`);
    const extId = optText(raw.extId, 200);
    return {
      uid,
      name: text(raw.name, 'name', 100),
      description: optText(raw.description, 500),
      extId: extId && extId.startsWith('catalog:playlist:') ? extId : null,
      createdAt: date(raw.createdAt, 'createdAt'),
      updatedAt: date(raw.updatedAt, 'updatedAt'),
      tracks: raw.tracks.map((t, j): PlaylistFileTrack => {
        if (!isObject(t) || !isObject(t.artist) || !isObject(t.album)) bad(`faixa ${j + 1} da playlist ${i + 1}`);
        const duration = typeof t.durationSeconds === 'number' && t.durationSeconds > 0 ? Math.round(t.durationSeconds) : null;
        return {
          extId: text(t.extId, 'extId', 200),
          title: text(t.title, 'title', 300),
          durationSeconds: duration,
          artist: { extId: optText(t.artist.extId, 200), name: text(t.artist.name, 'artist.name', 300) },
          album: {
            extId: optText(t.album.extId, 200),
            title: text(t.album.title, 'album.title', 300),
            coverUrl: httpUrl(t.album.coverUrl),
          },
        };
      }),
    };
  });

  const deletedPlaylists = rawDeleted.map((raw, i): PlaylistFileDeleted => {
    if (!isObject(raw)) bad(`playlist excluída ${i + 1}`);
    return { uid: text(raw.uid, 'uid', 64), deletedAt: date(raw.deletedAt, 'deletedAt') };
  });

  return {
    format: PLAYLIST_FILE_FORMAT,
    version: input.version,
    exportedAt: typeof input.exportedAt === 'string' ? input.exportedAt : '',
    playlists,
    deletedPlaylists,
  };
}
