import { useEffect, useRef, useState } from 'react';
import { api, AlbumDto, errorMessage, send, TrackDto } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import { retryDownloads, useLibrary } from '../library';
import { useNotice } from '../notice';
import { useNav } from '../nav';
import { playerControls } from '../player/usePlayerAudio';
import { fmtBitrate, fmtDuration, STATUS_LABEL, plural } from '../format';
import { usePlayerStore } from '../player/store';
import { usePlayback } from '../player/playback';
import { canPlayStatus, useStreaming } from '../streaming';
import { PlayingIcon, TrackPlayButton } from '../components/TrackPlayButton';

interface AlbumResponse {
  album: AlbumDto;
  tracks: (TrackDto & { catalogId?: string })[];
}

interface ProgressInfo {
  percent: number;
  status: TrackDto['downloadStatus'];
}

export function AlbumView({ id }: { id: number }) {
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const playing = usePlayback((s) => s.playing);
  const streaming = useStreaming((s) => s.enabled);
  const [data, setData] = useState<AlbumResponse | null>(null);
  const [error, setError] = useState('');
  const [importingTracks, setImportingTracks] = useState<Set<string>>(new Set());
  const [retrying, setRetrying] = useState(false);
  const [progressMap, setProgressMap] = useState<Record<number, ProgressInfo>>({});
  const [confirm, setConfirm] = useState<{ open: boolean; title: string; message: string; onConfirm: () => void } | null>(null);
  const go = useNav((s) => s.go);
  const showNotice = useNotice((s) => s.show);
  const pollingRef = useRef<Set<number>>(new Set());
  const startedRef = useRef<Set<number>>(new Set());
  const mountedRef = useRef(true);
  const notifiedRef = useRef(false);

  async function load() {
    try {
      const d = await api<AlbumResponse>(`/albums/${id}`);
      if (!mountedRef.current) return;
      setData(d);
      setError('');
    } catch (e) {
      if (!mountedRef.current) return;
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
  }, [id]);

  useEffect(() => {
    if (!data) return;
    data.tracks.forEach((t) => {
      if (t.id > 0 && (t.downloadStatus === 'downloading' || t.downloadStatus === 'pending')) {
        if (startedRef.current.has(t.id)) return;
        startedRef.current.add(t.id);
        startPolling(t.id);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  useEffect(() => {
    if (!data || notifiedRef.current) return;
    const localTracks = data.tracks.filter((t) => t.id > 0);
    if (localTracks.length === 0) return;
    const allDone = localTracks.every((t) => t.downloadStatus === 'ready' || t.downloadStatus === 'failed');
    const failedCount = localTracks.filter((t) => t.downloadStatus === 'failed').length;
    if (allDone && failedCount > 0) {
      notifiedRef.current = true;
      const firstError = localTracks.find((t) => t.downloadStatus === 'failed' && t.error)?.error ?? '';
      const summary = failedCount === localTracks.length
        ? `Não foi possível baixar nenhuma faixa do álbum "${data.album.title}".`
        : `${failedCount} de ${plural(localTracks.length, 'faixa', 'faixas')} do álbum "${data.album.title}" não ${failedCount === 1 ? 'pôde ser baixada' : 'puderam ser baixadas'}.`;
      showNotice(`${summary}${firstError ? ` ${firstError}` : ''}`, 'error');
    }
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
          // Atualiza o status local imediatamente para trocar a UI sem esperar load().
          setData((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              tracks: prev.tracks.map((t) =>
                t.id === trackId ? { ...t, downloadStatus: info.status as TrackDto['downloadStatus'] } : t,
              ),
            };
          });
          // Garante que o player enxergue a faixa como pronta e traz o erro, se falhou.
          api<TrackDto>(`/tracks/${trackId}`)
            .then((t) => {
              useLibrary.getState().upsert([t]);
              if (!mountedRef.current) return;
              setData((prev) => prev && {
                ...prev,
                tracks: prev.tracks.map((x) => (x.id === trackId ? { ...x, error: t.error } : x)),
              });
            })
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

  function askDeleteAlbum() {
    if (!data) return;
    setConfirm({
      open: true,
      title: 'Excluir álbum',
      message: `Excluir o álbum "${data.album.title}"? Todas as faixas dele são apagadas do aparelho.`,
      onConfirm: async () => {
        setConfirm(null);
        try {
          await send('DELETE', `/albums/${id}`);
          go({ kind: 'library' });
        } catch (e) {
          setError(errorMessage(e));
        }
      },
    });
  }

  function askDeleteTrack(trackId: number) {
    const track = data?.tracks.find((t) => t.id === trackId);
    if (!track) return;
    setConfirm({
      open: true,
      title: 'Excluir faixa',
      message: `Excluir "${track.title}"?`,
      onConfirm: async () => {
        setConfirm(null);
        try {
          await send('DELETE', `/tracks/${trackId}`);
          load();
        } catch (e) {
          setError(errorMessage(e));
        }
      },
    });
  }

  async function importTrack(catalogId: string) {
    setImportingTracks((prev) => new Set(prev).add(catalogId));
    try {
      const { track } = await send<{ track: TrackDto }>('POST', '/import/track', { catalogId });
      // Atualiza a lista localmente enquanto o load() busca dados frescos.
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          tracks: prev.tracks.map((t) =>
            t.catalogId === catalogId ? { ...track, catalogId } : t,
          ),
        };
      });
      startPolling(track.id);
      load();
    } catch (e) {
      showNotice(errorMessage(e), 'error');
    } finally {
      setImportingTracks((prev) => {
        const next = new Set(prev);
        next.delete(catalogId);
        return next;
      });
    }
  }

  /** Baixa de novo as faixas com falha e importa as do catálogo que ainda não estão no aparelho. */
  async function downloadMissing(localIds: number[], catalogIds: string[]) {
    setRetrying(true);
    try {
      if (localIds.length > 0) {
        const queued = await retryDownloads(localIds);
        if (!mountedRef.current) return;
        const queuedIds = new Set(queued.map((t) => t.id));
        setData((prev) => prev && {
          ...prev,
          tracks: prev.tracks.map((t) => queuedIds.has(t.id) ? { ...t, downloadStatus: 'pending' as const, error: null } : t),
        });
        setProgressMap((prev) => {
          const next = { ...prev };
          queuedIds.forEach((qid) => delete next[qid]);
          return next;
        });
        queued.forEach((t) => {
          startedRef.current.add(t.id);
          startPolling(t.id);
        });
      }
      for (const catalogId of catalogIds) {
        if (!mountedRef.current) return;
        await importTrack(catalogId);
      }
      notifiedRef.current = false; // avisa de novo se voltar a falhar
    } catch (e) {
      if (mountedRef.current) showNotice(errorMessage(e), 'error');
    } finally {
      if (mountedRef.current) setRetrying(false);
    }
  }

  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Carregando…</p>;

  const { album, tracks } = data;
  // Faixas que podem tocar: baixadas, ou (com o streaming ligado) ainda baixando/com falha.
  const statusOf = (t: (typeof tracks)[number]) => progressMap[t.id]?.status ?? t.downloadStatus;
  const readyIds = tracks.filter((t) => t.id > 0 && canPlayStatus(statusOf(t), streaming)).map((t) => String(t.id));
  const failedIds = tracks.filter((t) => t.id > 0 && statusOf(t) === 'failed').map((t) => t.id);
  const remoteIds = tracks.filter((t) => t.id === 0 && t.catalogId).map((t) => t.catalogId!);
  const missingCount = failedIds.length + remoteIds.length;
  const albumIsCurrent = !!currentTrackId && tracks.some((t) => t.id > 0 && String(t.id) === currentTrackId);

  return (
    <section>
      <div className="header">
        {album.coverUrl && <img src={album.coverUrl} alt={`Capa de ${album.title}`} />}
        <div>
          <div className="muted">Álbum</div>
          <h1>{album.title}</h1>
          <div>
            {album.artistName}
            {album.releaseYear ? ` · ${album.releaseYear}` : ''} · {plural(tracks.length, 'faixa', 'faixas')}
          </div>
        </div>
      </div>
      <div className="actions">
        <button
          className="primary"
          disabled={readyIds.length === 0}
          onClick={() => {
            // Álbum já é o que está tocando: o botão pausa/continua em vez de recomeçar.
            if (albumIsCurrent) return playing ? playerControls.pause() : playerControls.play();
            void playerControls.playPlaylist(readyIds, false, { kind: 'album', id });
          }}
        >
          {albumIsCurrent && playing ? 'Pausar' : albumIsCurrent ? 'Continuar' : 'Tocar'}
        </button>
        <button disabled={readyIds.length === 0} onClick={() => playerControls.playPlaylist(readyIds, true, { kind: 'album', id })}>Aleatório</button>
        {missingCount > 0 && (
          <button disabled={retrying} onClick={() => downloadMissing(failedIds, remoteIds)}>
            {retrying ? 'Baixando…' : `Baixar ${missingCount === 1 ? 'a que falta' : `as ${missingCount} que faltam`}`}
          </button>
        )}
        <button className="danger" onClick={askDeleteAlbum}>Excluir álbum</button>
      </div>

      <ol className="tracks">
        {tracks.map((t, i) => {
          const isLocal = t.id > 0;
          const isRemote = t.id === 0 && t.catalogId;
          const progress = isLocal ? progressMap[t.id] : undefined;
          const effectiveStatus = progress?.status ?? t.downloadStatus;
          const ready = isLocal && effectiveStatus === 'ready';
          const playable = isLocal && canPlayStatus(effectiveStatus, streaming);
          const showProgress = isLocal && effectiveStatus === 'downloading' && (progress?.percent ?? 0) < 100;

          return (
            <li key={`${t.id}-${i}`} className={`track ${ready ? '' : 'unavailable'} ${isLocal && String(t.id) === currentTrackId ? 'playing' : ''}`}>
              <TrackPlayButton
                trackId={isLocal ? t.id : null}
                title={t.title}
                ready={playable}
                onPlay={() => playerControls.playFrom(readyIds, Math.max(0, readyIds.indexOf(String(t.id))), { kind: 'album', id })}
              />
              <span className="num muted">
                {isLocal && String(t.id) === currentTrackId && playing ? <PlayingIcon /> : (t.trackNumber ?? i + 1)}
              </span>
              <div className="info">
                <div className="title">{t.title}</div>
                <div className="muted">{t.artistName}</div>
                {isLocal && effectiveStatus === 'pending' && <div className="muted">{STATUS_LABEL.pending}</div>}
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
              {effectiveStatus === 'failed' && (
                <span className="status failed" title={t.error ?? undefined}>
                  Falhou
                </span>
              )}
              {isRemote && <span className="status pending">Não baixada</span>}
              <span className="muted">{fmtDuration(t.durationSeconds)}</span>
              {ready ? (
                <button className="danger" onClick={() => askDeleteTrack(t.id)}>Excluir</button>
              ) : isLocal && effectiveStatus === 'failed' ? (
                <button
                  className="retry-btn"
                  disabled={retrying}
                  aria-label="Tentar de novo"
                  title={t.error ? `Tentar de novo (${t.error})` : 'Tentar de novo'}
                  onClick={() => downloadMissing([t.id], [])}
                >
                  <span className="retry-icon" aria-hidden="true">↻</span>
                  <span className="retry-label">Tentar de novo</span>
                </button>
              ) : isRemote ? (
                <button
                  disabled={importingTracks.has(t.catalogId!)}
                  onClick={() => t.catalogId && importTrack(t.catalogId)}
                >
                  {importingTracks.has(t.catalogId!) ? 'Importando…' : 'Importar'}
                </button>
              ) : null}
            </li>
          );
        })}
      </ol>

      {confirm && (
        <ConfirmModal
          open={confirm.open}
          title={confirm.title}
          message={confirm.message}
          confirmText="Excluir"
          cancelText="Cancelar"
          danger
          onConfirm={confirm.onConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
    </section>
  );
}
