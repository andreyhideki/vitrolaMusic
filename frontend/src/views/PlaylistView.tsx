import { CSSProperties, FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { closestCenter, DndContext, DragEndEvent, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { playlistCandidates } from '../playlistCandidates';
import { api, errorMessage, PlaylistDetail, send, TrackDto } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import { retryDownloads, useLibrary } from '../library';
import { useNav } from '../nav';
import { playerControls } from '../player/usePlayerAudio';
import { fmtBitrate, fmtDuration, STATUS_LABEL, plural } from '../format';
import { usePlayerStore } from '../player/store';
import { usePlayback } from '../player/playback';
import { canPlayStatus, useStreaming } from '../streaming';
import { PlayingIcon, TrackPlayButton } from '../components/TrackPlayButton';

/** Linha da playlist reordenável por arrastar (pela alça ⋮⋮). */
function SortableRow({ id, className, children }: { id: number; className: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : undefined,
    position: 'relative',
    zIndex: isDragging ? 1 : undefined,
  };
  return (
    <li ref={setNodeRef} style={style} className={`${className} ${isDragging ? 'dragging' : ''}`}>
      <button ref={setActivatorNodeRef} className="drag-handle" aria-label="Arrastar para reordenar" title="Arrastar para reordenar" {...attributes} {...listeners}>
        ⋮⋮
      </button>
      {children}
    </li>
  );
}

/** Quantas sugestões mostrar por vez. */
const SUGGESTIONS = 5;

interface PlaylistViewState {
  query: string;
  searchResults: TrackDto[];
}

export function PlaylistView({ id }: { id: number }) {
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const playing = usePlayback((s) => s.playing);
  const streaming = useStreaming((s) => s.enabled);
  const { saveState, getState } = useNav();
  const saved = getState<PlaylistViewState>({ kind: 'playlist', id });
  const [detail, setDetail] = useState<PlaylistDetail | null>(null);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteTracks, setDeleteTracks] = useState(false);
  const [query, setQuery] = useState(saved?.query ?? '');
  const [searchResults, setSearchResults] = useState<TrackDto[]>(saved?.searchResults ?? []);
  const [suggestions, setSuggestions] = useState<TrackDto[]>([]);
  const [suggestionsAvailable, setSuggestionsAvailable] = useState(0);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  /** Sugestões já vistas: "Outras sugestões" pede músicas diferentes destas. */
  const seenSuggestions = useRef<number[]>([]);
  const [adding, setAdding] = useState<Set<number>>(new Set());
  const [retrying, setRetrying] = useState(false);
  const go = useNav((s) => s.go);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const byId = useLibrary((s) => s.byId);

  async function load(): Promise<PlaylistDetail | null> {
    try {
      const d = await api<PlaylistDetail>(`/playlists/${id}`);
      useLibrary.getState().upsert(d.entries.map((e) => e.track));
      setDetail(d);
      setError('');
      return d;
    } catch (e) {
      setError(errorMessage(e));
      return null;
    }
  }

  /** Põe no cache (para o watchTrack acompanhar) só o que ele ainda não conhece: não pisa em status mais novo. */
  function cacheUnknown(list: TrackDto[]) {
    const known = useLibrary.getState().byId;
    useLibrary.getState().upsert(list.filter((t) => !known[String(t.id)]));
  }

  async function loadSuggestions(more = false) {
    if (!more) seenSuggestions.current = [];
    setLoadingSuggestions(true);
    try {
      const exclude = seenSuggestions.current.join(',');
      const s = await api<{ tracks: TrackDto[]; available: number }>(
        `/playlists/${id}/suggestions?limit=${SUGGESTIONS}${exclude ? `&exclude=${exclude}` : ''}`,
      );
      // Já mostrou todas e o sorteio recomeçou: a lista de "já vistas" recomeça também.
      const seen = new Set(seenSuggestions.current);
      if (s.tracks.some((t) => seen.has(t.id))) seenSuggestions.current = [];
      seenSuggestions.current = [...seenSuggestions.current, ...s.tracks.map((t) => t.id)].slice(-500);
      cacheUnknown(s.tracks);
      setSuggestions(s.tracks);
      setSuggestionsAvailable(s.available);
    } catch {
      setSuggestions([]);
      setSuggestionsAvailable(0);
    } finally {
      setLoadingSuggestions(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    setDetail(null);
    setError('');
    // Ao abrir a playlist, tenta baixar de novo (uma vez) as faixas que falharam.
    load().then((d) => {
      if (cancelled || !d) return;
      const failed = [...new Set(d.entries.filter((e) => e.track.downloadStatus === 'failed').map((e) => e.track.id))];
      if (failed.length > 0 && navigator.onLine !== false) retryDownloads(failed).catch(() => {});
    });
    loadSuggestions();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Adicionou todas as sugestões da vez: traz outras, se houver.
  useEffect(() => {
    if (suggestions.length === 0 && suggestionsAvailable > 0 && !loadingSuggestions) loadSuggestions(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestions.length, suggestionsAvailable]);

  useEffect(() => {
    saveState({ kind: 'playlist', id }, { query, searchResults });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, searchResults]);

  if (!detail) return error ? <p className="error">{error}</p> : <p className="muted">Carregando…</p>;

  const entries = detail.entries;
  const ids = entries.map((e) => String(e.track.id));

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      setError('');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const source = { kind: 'playlist' as const, id };
  // Resultados e sugestões mostram o status atual (cache), não o do snapshot, e saem quando entram na playlist.
  const shownResults = playlistCandidates(searchResults, byId, ids.map(Number));
  const shownSuggestions = playlistCandidates(suggestions, byId, ids.map(Number));
  // Status vem do cache da biblioteca, que acompanha os downloads em andamento.
  const failedIds = entries
    .map((e) => byId[String(e.track.id)] ?? e.track)
    .filter((t) => t.downloadStatus === 'failed')
    .map((t) => t.id);

  async function retry(trackIds: number[]) {
    setRetrying(true);
    try {
      await retryDownloads([...new Set(trackIds)]);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRetrying(false);
    }
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id || !detail) return;
    const from = entries.findIndex((e) => e.entryId === active.id);
    const to = entries.findIndex((e) => e.entryId === over.id);
    if (from < 0 || to < 0) return;
    const reordered = arrayMove(entries, from, to);
    setDetail({ ...detail, entries: reordered }); // otimista: evita a linha "pular" de volta
    run(() => send('PATCH', `/playlists/${id}/order`, { entryIds: reordered.map((e) => e.entryId) }));
  }

  const remove = (entryId: number) => run(() => send('DELETE', `/playlists/${id}/entries/${entryId}`));

  async function addTrack(trackId: number) {
    setAdding((prev) => new Set(prev).add(trackId));
    try {
      await run(() => send('POST', `/playlists/${id}/tracks`, { trackIds: [trackId] }));
      // Tira só a adicionada; as outras sugestões continuam (sem nenhuma, o efeito sorteia outras).
      if (suggestions.some((t) => t.id === trackId)) {
        setSuggestions((prev) => prev.filter((t) => t.id !== trackId));
        setSuggestionsAvailable((n) => Math.max(0, n - 1));
      }
    } finally {
      setAdding((prev) => {
        const next = new Set(prev);
        next.delete(trackId);
        return next;
      });
    }
  }

  async function onSearch(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q.length < 2) return;
    try {
      const r = await api<{ tracks: TrackDto[] }>(`/library/search?q=${encodeURIComponent(q)}`);
      const existing = new Set(entries.map((e) => e.track.id));
      const found = r.tracks.filter((t) => !existing.has(t.id));
      cacheUnknown(found);
      setSearchResults(found);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  function askDeletePlaylist() {
    setDeleteTracks(false);
    setConfirmDelete(true);
  }

  async function deletePlaylist() {
    setConfirmDelete(false);
    try {
      await send('DELETE', `/playlists/${id}${deleteTracks ? '?tracks=1' : ''}`);
      go({ kind: 'playlists' });
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <section>
      <div className="header">
        <div>
          <div className="muted">Playlist</div>
          <h1>{detail.name}</h1>
          <div>{plural(entries.length, 'faixa', 'faixas')}</div>
        </div>
      </div>

      <div className="actions">
        <button className="primary" disabled={entries.length === 0} onClick={() => playerControls.playPlaylist(ids, false, source)}>
          Tocar
        </button>
        <button disabled={entries.length === 0} onClick={() => playerControls.playPlaylist(ids, true, source)}>
          Aleatório
        </button>
        {failedIds.length > 0 && (
          <button disabled={retrying} onClick={() => retry(failedIds)}>
            {retrying ? 'Baixando…' : `Baixar ${failedIds.length === 1 ? 'a que falhou' : `as ${failedIds.length} que falharam`}`}
          </button>
        )}
        <button onClick={askDeletePlaylist}>Excluir playlist</button>
      </div>

      {error && <p className="error">{error}</p>}

      {entries.length === 0 && <p className="muted">Adicione músicas pela busca abaixo ou pela tela do álbum.</p>}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={entries.map((e) => e.entryId)} strategy={verticalListSortingStrategy}>
      <ol className="tracks">
        {entries.map((e, i) => {
          const t = byId[String(e.track.id)] ?? e.track;
          const ready = t.downloadStatus === 'ready';
          return (
            <SortableRow key={e.entryId} id={e.entryId} className={`track ${ready ? '' : 'unavailable'} ${String(t.id) === currentTrackId ? 'playing' : ''}`}>
              <TrackPlayButton trackId={t.id} title={t.title} ready={canPlayStatus(t.downloadStatus, streaming)} onPlay={() => playerControls.playFrom(ids, i, source)} />
              <span className="num muted">{String(t.id) === currentTrackId && playing ? <PlayingIcon /> : i + 1}</span>
              <div className="info">
                <div className="title">{t.title}</div>
                <div className="muted">
                  {t.artistName} · {t.albumTitle}
                </div>
              </div>
              <span className={`status ${t.downloadStatus}`}>{STATUS_LABEL[t.downloadStatus]}</span>
              {t.bitrateKbps && <span className="muted bitrate">{fmtBitrate(t.bitrateKbps)}</span>}
              <span className="muted">{fmtDuration(t.durationSeconds)}</span>
              {t.downloadStatus === 'failed' && (
                <button
                  className="retry-btn"
                  disabled={retrying}
                  aria-label="Tentar de novo"
                  title={t.error ? `Tentar de novo (${t.error})` : 'Tentar de novo'}
                  onClick={() => retry([t.id])}
                >
                  <span className="retry-icon" aria-hidden="true">↻</span>
                  <span className="retry-label">Tentar de novo</span>
                </button>
              )}
              <button onClick={() => remove(e.entryId)}>Remover</button>
            </SortableRow>
          );
        })}
      </ol>
      </SortableContext>
      </DndContext>

      <h2>Adicionar músicas</h2>
      <form className="search" onSubmit={onSearch}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar na biblioteca"
        />
        <button type="submit">Buscar</button>
      </form>

      {shownResults.length > 0 && (
        <ol className="tracks">
          {shownResults.map((t) => (
            <li key={t.id} className="track">
              <TrackPlayButton trackId={t.id} title={t.title} ready={canPlayStatus(t.downloadStatus, streaming)} onPlay={() => playerControls.playFrom([String(t.id)], 0)} />
              <div className="info">
                <div>{t.title}</div>
                <div className="muted">{t.artistName} · {t.albumTitle}</div>
              </div>
              <span className={`status ${t.downloadStatus}`}>{STATUS_LABEL[t.downloadStatus]}</span>
              <span className="muted">{fmtDuration(t.durationSeconds)}</span>
              <button onClick={() => addTrack(t.id)} disabled={adding.has(t.id)}>
                {adding.has(t.id) ? 'Adicionando…' : 'Adicionar'}
              </button>
            </li>
          ))}
        </ol>
      )}

      {shownSuggestions.length > 0 && (
        <>
          <div className="suggestions-header">
            <h2>Sugestões</h2>
            {suggestionsAvailable > suggestions.length && (
              <button
                className="suggestions-refresh"
                onClick={() => loadSuggestions(true)}
                disabled={loadingSuggestions}
                aria-label="Outras sugestões"
                title="Outras sugestões"
              >
                <span aria-hidden="true" className={loadingSuggestions ? 'spin' : undefined}>↻</span> Outras
              </button>
            )}
          </div>
          <ol className="tracks">
            {shownSuggestions.map((t) => (
              <li key={t.id} className="track">
                <TrackPlayButton trackId={t.id} title={t.title} ready={canPlayStatus(t.downloadStatus, streaming)} onPlay={() => playerControls.playFrom([String(t.id)], 0)} />
                <div className="info">
                  <div>{t.title}</div>
                  <div className="muted">{t.artistName} · {t.albumTitle}</div>
                </div>
                <span className={`status ${t.downloadStatus}`}>{STATUS_LABEL[t.downloadStatus]}</span>
                <span className="muted">{fmtDuration(t.durationSeconds)}</span>
                <button onClick={() => addTrack(t.id)} disabled={adding.has(t.id)}>
                  {adding.has(t.id) ? 'Adicionando…' : 'Adicionar'}
                </button>
              </li>
            ))}
          </ol>
        </>
      )}

      <ConfirmModal
        open={confirmDelete}
        title="Excluir playlist"
        message={
          deleteTracks
            ? `Excluir esta playlist e apagar ${entries.length === 1 ? 'a música dela' : `as ${entries.length} músicas dela`}? Elas saem também da biblioteca, do aparelho e de outras playlists.`
            : 'Excluir esta playlist? As músicas continuam na biblioteca.'
        }
        confirmText="Excluir"
        cancelText="Cancelar"
        danger
        onConfirm={deletePlaylist}
        onCancel={() => setConfirmDelete(false)}
      >
        {entries.length > 0 && (
          <label className="toggle confirm-option">
            <input type="checkbox" checked={deleteTracks} onChange={(e) => setDeleteTracks(e.target.checked)} />
            <span>Apagar também as músicas desta playlist</span>
          </label>
        )}
      </ConfirmModal>
    </section>
  );
}
