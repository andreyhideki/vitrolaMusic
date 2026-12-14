import { useEffect, useRef, useState } from 'react';
import { api, AlbumDto, AlbumPreviewResponse, errorMessage, send, TrackDto } from '../api';
import { useLibrary } from '../library';
import { useNav } from '../nav';
import { useNotice } from '../notice';
import { playerControls } from '../player/usePlayerAudio';
import { fmtBitrate, fmtDuration, STATUS_LABEL, plural } from '../format';
import { usePlayerStore } from '../player/store';
import { usePlayback } from '../player/playback';
import { canPlayStatus, useStreaming } from '../streaming';
import { PlayingIcon, TrackPlayButton } from '../components/TrackPlayButton';

interface ProgressInfo {
  percent: number;
  status: TrackDto['downloadStatus'];
}

/** Prévia de um álbum ou de uma playlist do catálogo externo, com importação. */
export function AlbumPreviewView({ catalogId, type = 'album' }: { catalogId: string; type?: 'album' | 'playlist' }) {
  const isPlaylist = type === 'playlist';
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const playing = usePlayback((s) => s.playing);
  const streaming = useStreaming((s) => s.enabled);
  const [data, setData] = useState<AlbumPreviewResponse | null>(null);
  const [error, setError] = useState('');
  const [importingAlbum, setImportingAlbum] = useState(false);
  const [importedTrackIds, setImportedTrackIds] = useState<Set<number>>(new Set());
  const [progressMap, setProgressMap] = useState<Record<number, ProgressInfo>>({});
  const replace = useNav((s) => s.replace);
  const pollingRef = useRef<Set<number>>(new Set());
  const startedRef = useRef<Set<number>>(new Set());
  const mountedRef = useRef(true);

  async function load() {
    try {
      const d = await api<AlbumPreviewResponse>(`/preview/${type}?catalogId=${catalogId}`);
      useLibrary.getState().upsert(d.tracks.filter((t) => t.localTrackId !== null));
      setData(d);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    setData(null);
    setError('');
    setProgressMap({});
    pollingRef.current.clear();
    startedRef.current.clear();
    load();
    return () => {
      mountedRef.current = false;
      pollingRef.current.clear();
      startedRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogId, type]);

  useEffect(() => {
    if (!data) return;
    data.tracks.forEach((t) => {
      const localId = t.localTrackId;
      if (localId && (t.downloadStatus === 'downloading' || t.downloadStatus === 'pending')) {
        if (startedRef.current.has(localId)) return;
        startedRef.current.add(localId);
        startPolling(localId);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  function startPolling(trackId: number) {
    if (pollingRef.current.has(trackId)) return;
    pollingRef.current.add(trackId);

    const tick = async () => {
      if (!pollingRef.current.has(trackId) || !mountedRef.current) return;
      try {
        const info = await api<ProgressInfo>(`/tracks/${trackId}/progress`);
        if (!mountedRef.current) return;
        setProgressMap((prev) => ({ ...prev, [trackId]: info }));
        if (info.status === 'ready' || info.status === 'failed') {
          pollingRef.current.delete(trackId);
          setData((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              tracks: prev.tracks.map((t) =>
                t.localTrackId === trackId ? { ...t, downloadStatus: info.status as TrackDto['downloadStatus'] } : t,
              ),
            };
          });
          // Garante que o player enxergue a faixa como pronta.
          api<TrackDto>(`/tracks/${trackId}`)
            .then((t) => useLibrary.getState().upsert([t]))
            .catch(() => {});
          return;
        }
      } catch {
        // ignora erro temporário
      }
      setTimeout(tick, 2000);
    };
    tick();
  }

  /** Abre o álbum/playlist importado no lugar da prévia: o "voltar" leva de volta à busca. */
  function openLocal(id: number) {
    replace(isPlaylist ? { kind: 'playlist', id } : { kind: 'album', id });
  }

  async function importAlbum() {
    if (!data || importingAlbum) return;
    setImportingAlbum(true);
    const title = data.album.title;
    try {
      const id = isPlaylist
        ? (await send<{ playlistId: number }>('POST', '/import/playlist', { catalogId: data.catalogId })).playlistId
        : (await send<{ albumId: number }>('POST', '/import/album', { catalogId: data.catalogId })).albumId;
      // A importação pode demorar (a playlist vem paginada do catálogo). Se a pessoa já saiu
      // da prévia (ex.: foi importar outra playlist), não troca a tela em que ela está agora.
      if (mountedRef.current) openLocal(id);
      else useNotice.getState().show(`${isPlaylist ? 'Playlist' : 'Álbum'} "${title}" importado`, 'success');
    } catch (e) {
      if (mountedRef.current) {
        setError(errorMessage(e));
        setImportingAlbum(false);
      } else {
        useNotice.getState().show(`Não foi possível importar "${title}": ${errorMessage(e)}`, 'error');
      }
    }
  }

  async function importTrack(trackCatalogId: string) {
    try {
      const { track } = await send<{ track: TrackDto }>('POST', '/import/track', { catalogId: trackCatalogId });
      useLibrary.getState().upsert([track]);
      setImportedTrackIds((prev) => new Set(prev).add(track.id));
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          tracks: prev.tracks.map((t) =>
            t.catalogId === trackCatalogId ? { ...t, localTrackId: track.id, downloadStatus: track.downloadStatus } : t,
          ),
        };
      });
      startPolling(track.id);
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  function playTrack(trackId: number, index: number) {
    const ids = data?.tracks.map((t) => String(t.localTrackId ?? 0)).filter((id) => id !== '0') ?? [];
    playerControls.playFrom(ids, Math.max(0, ids.indexOf(String(trackId))));
  }

  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Carregando…</p>;

  const { album, tracks } = data;

  return (
    <section>
      <div className="header">
        {album.coverUrl && <img src={album.coverUrl} alt={`Capa de ${album.title}`} />}
        <div>
          <div className="muted">{isPlaylist ? 'Pré-visualização da playlist' : 'Pré-visualização do álbum'}</div>
          <h1>{album.title}</h1>
          <div>
            {isPlaylist && album.artistName ? 'por ' : ''}
            {album.artistName}
            {album.releaseYear ? ` · ${album.releaseYear}` : ''} · {plural(tracks.length, 'faixa', 'faixas')}
          </div>
        </div>
      </div>
      <div className="actions">
        {data.localId !== null && !importingAlbum ? (
          <>
            <button className="primary" onClick={() => openLocal(data.localId!)}>
              {isPlaylist ? 'Abrir playlist' : 'Abrir álbum'}
            </button>
            {/* Reimportar não duplica: só acrescenta as faixas novas da playlist do catálogo. */}
            {isPlaylist && <button onClick={importAlbum}>Atualizar do catálogo</button>}
          </>
        ) : (
          <button className="primary" onClick={importAlbum} disabled={importingAlbum}>
            {importingAlbum ? 'Importando…' : isPlaylist ? 'Importar playlist' : 'Importar álbum'}
          </button>
        )}
      </div>

      <ol className="tracks">
        {tracks.map((t, i) => {
          const localId = t.localTrackId;
          const progress = localId ? progressMap[localId] : undefined;
          const effectiveStatus = progress?.status ?? t.downloadStatus;
          const ready = effectiveStatus === 'ready' && localId !== null;
          const playable = localId !== null && canPlayStatus(effectiveStatus, streaming);
          const downloading = localId !== null && effectiveStatus !== 'ready' && effectiveStatus !== 'failed';
          const showProgress = downloading && (progress?.percent ?? 0) < 100;
          const imported = localId !== null && importedTrackIds.has(localId);

          return (
            <li key={t.catalogId} className={`track ${ready ? '' : 'unavailable'} ${localId !== null && String(localId) === currentTrackId ? 'playing' : ''}`}>
              <TrackPlayButton trackId={localId} title={t.title} ready={playable} onPlay={() => localId && playTrack(localId, i)} />
              <span className="num muted">
                {localId !== null && String(localId) === currentTrackId && playing ? <PlayingIcon /> : (t.trackNumber ?? i + 1)}
              </span>
              <div className="info">
                <div className="title">{t.title}</div>
                <div className="muted">{isPlaylist && t.albumTitle ? `${t.artistName} · ${t.albumTitle}` : t.artistName}</div>
                {showProgress && (
                  <div className="track-progress">
                    <div className="track-progress-bar">
                      <div className="track-progress-fill" style={{ width: `${progress?.percent ?? 0}%` }} />
                    </div>
                    <span className="muted">{progress?.percent ?? 0}%</span>
                  </div>
                )}
              </div>
              {ready && (
                <>
                  <span className="status ready">{STATUS_LABEL.ready}</span>
                  {t.bitrateKbps && <span className="muted bitrate">{fmtBitrate(t.bitrateKbps)}</span>}
                </>
              )}
              <span className="muted">{fmtDuration(t.durationSeconds)}</span>
              <button
                disabled={ready || imported}
                onClick={() => importTrack(t.catalogId)}
              >
                {ready ? 'Baixada' : imported ? 'Importando…' : 'Importar'}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
