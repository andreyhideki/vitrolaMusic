import { useAuth } from './auth';

export type DownloadStatus = 'pending' | 'downloading' | 'ready' | 'failed';

export interface TrackDto {
  id: number;
  title: string;
  durationSeconds: number | null;
  trackNumber: number | null;
  downloadStatus: DownloadStatus;
  error: string | null;
  albumId: number;
  albumTitle: string;
  coverUrl: string | null;
  releaseYear: number | null;
  artistId: number;
  artistName: string;
  genreId: number | null;
  genreName: string | null;
  bitrateKbps: number | null;
  /** Loudness integrada em LUFS (null = ainda não analisada). */
  loudnessLufs: number | null;
}

export interface AlbumDto {
  id: number;
  title: string;
  coverUrl: string | null;
  releaseYear: number | null;
  artistId: number;
  artistName: string;
  genreId: number | null;
  genreName: string | null;
}

export interface GenreDto {
  id: number;
  name: string;
}

export interface LibraryResponse {
  albums: AlbumDto[];
  tracks: TrackDto[];
}

export interface AlbumPreviewResponse {
  album: AlbumDto;
  tracks: (TrackDto & { catalogId: string; localTrackId: number | null })[];
  catalogId: string;
  /** Álbum ou playlist local já importado deste item do catálogo. */
  localId: number | null;
}

export interface AppSettings {
  audioQuality: 'low' | 'medium' | 'high';
  mediaDir: string;
  streamWithoutDownload: boolean;
  cleanupUnusedAfterDays: number;
  crossfadeSeconds: number;
  normalizeVolume: boolean;
}

export interface ArtistDto {
  id: number;
  name: string;
  imageUrl: string | null;
}

export interface PlaylistSummary {
  id: number;
  name: string;
  description: string | null;
  trackCount: number;
  /** Até 4 capas de álbuns das faixas, para o mosaico (vazio se nenhuma tem capa). */
  covers?: string[];
}

export interface PlaylistDetail {
  id: number;
  name: string;
  description: string | null;
  entries: { entryId: number; position: number; track: TrackDto }[];
}

export interface ExternalTrack {
  catalogId: string;
  title: string;
  artistName: string;
  albumTitle: string;
  coverUrl: string | null;
  durationSeconds: number | null;
}

export interface ExternalPlaylist {
  catalogId: string;
  title: string;
  ownerName: string;
  coverUrl: string | null;
  trackCount: number;
}

export interface ExternalAlbum {
  catalogId: string;
  title: string;
  artistName: string;
  coverUrl: string | null;
}

export interface SearchResponse {
  local: { tracks: TrackDto[]; albums: AlbumDto[]; artists: ArtistDto[]; playlists: PlaylistSummary[] };
  external: {
    tracks: ExternalTrack[];
    albums: ExternalAlbum[];
    /** Playlists do catálogo (versões antigas da API não mandam). */
    playlists?: ExternalPlaylist[];
    artists: { catalogId: string; name: string; imageUrl: string | null }[];
  };
  warning?: string;
}

export type AnalyticsPeriod = 'day' | 'week' | 'month' | 'year';

export interface AnalyticsResponse {
  totalPlays: number;
  totalSkipped: number;
  totalSeconds: number;
  topTracks: { trackTitle: string; artistName: string | null; plays: number; seconds: number }[];
  topArtists: { name: string | null; plays: number; seconds: number }[];
  topAlbums: { albumTitle: string | null; artistName: string | null; plays: number; seconds: number }[];
  topGenres: { name: string | null; plays: number; seconds: number }[];
  timeline: { bucket: string; plays: number; seconds: number; skipped: number }[];
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) useAuth.getState().expired();
  if (!res.ok) {
    throw Object.assign(new Error((data as { error?: string }).error ?? `Erro ${res.status}`), { status: res.status });
  }
  return data as T;
}

export function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  return api<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : 'Erro inesperado';
}
