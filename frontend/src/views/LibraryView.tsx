import { ReactNode, useEffect, useState } from 'react';
import { PlaylistCover } from '../components/PlaylistCover';
import { api, AlbumDto, errorMessage, GenreDto, LibraryResponse, PlaylistSummary, send, TrackDto } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import { useLibrary } from '../library';
import { useNav } from '../nav';
import { playerControls } from '../player/usePlayerAudio';
import { usePlayerStore } from '../player/store';
import { usePlayback } from '../player/playback';
import { TrackList } from '../components/TrackList';
import { AlbumCarousel } from '../components/AlbumCarousel';
import { fmtBytes, matchesText, plural } from '../format';
import { takeLimit, useHomePrefs } from '../homePrefs';
import { AlbumList, HomeLayout, loadHomeLayout, PlaylistList, saveHomeLayout } from '../components/MediaList';

type LibraryMode = 'home' | 'playlists' | 'albums' | 'tracks';

const VIEW_OPTIONS: { id: LibraryMode; label: string }[] = [
  { id: 'home', label: 'Tudo' },
  { id: 'playlists', label: 'Playlists' },
  { id: 'albums', label: 'Álbuns' },
  { id: 'tracks', label: 'Músicas' },
];

/** Cabeçalho de seção da visão "Tudo", com "Ver todos" quando a lista foi cortada pelo limite. */
function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="album-section-header">
      <h2>{title}</h2>
      {action}
    </div>
  );
}

interface LibraryState {
  genre: number | '';
  view: LibraryMode;
  query?: string;
}

const FILTER_PLACEHOLDER: Record<Exclude<LibraryMode, 'home'>, string> = {
  playlists: 'Filtrar playlists pelo nome',
  albums: 'Filtrar álbuns por nome ou artista',
  tracks: 'Filtrar músicas por nome, artista ou álbum',
};

export function LibraryView() {
  const { saveState, getState } = useNav();
  const saved = getState<LibraryState>({ kind: 'library' });
  const [library, setLibrary] = useState<LibraryResponse | null>(null);
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [genres, setGenres] = useState<GenreDto[]>([]);
  const [usage, setUsage] = useState<{ bytes: number; trackCount: number } | null>(null);
  const [genre, setGenre] = useState<number | ''>(saved?.genre ?? '');
  const [view, setViewState] = useState<LibraryMode>(saved?.view ?? 'home');
  // Filtro por texto dos modos Playlists / Álbuns / Músicas (some ao trocar de modo).
  const [query, setQuery] = useState(saved?.query ?? '');
  const setView = (v: LibraryMode) => {
    if (v !== view) setQuery('');
    setViewState(v);
  };
  const limit = useHomePrefs((s) => s.limit);
  const [layout, setLayoutState] = useState<HomeLayout>(loadHomeLayout);
  const setLayout = (l: HomeLayout) => {
    saveHomeLayout(l);
    setLayoutState(l);
  };
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<{
    open: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    onCancel?: () => void;
  } | null>(null);
  const go = useNav((s) => s.go);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const playing = usePlayback((s) => s.playing);
  const byId = useLibrary((s) => s.byId);
  const currentAlbumId = currentTrackId ? byId[currentTrackId]?.albumId : undefined;

  async function load() {
    try {
      const [lib, plist, glist, u] = await Promise.all([
        api<LibraryResponse>(genre === '' ? '/library' : `/library?genre=${genre}`),
        api<PlaylistSummary[]>('/playlists'),
        api<GenreDto[]>('/library/genres'),
        api<{ bytes: number; trackCount: number }>('/library/usage'),
      ]);
      useLibrary.getState().upsert(lib.tracks);
      setLibrary(lib);
      setPlaylists(plist);
      setGenres(glist);
      setUsage(u);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [genre, view]);

  useEffect(() => {
    saveState({ kind: 'library' }, { genre, view, query });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [genre, view, query]);

  useEffect(() => {
    const interval = setInterval(() => {
      load();
    }, 5000);
    const onVisibility = () => {
      if (!document.hidden) load();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [genre]);

  async function deleteTrack(trackId: number) {
    try {
      await send('DELETE', `/tracks/${trackId}`);
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function deleteAlbum(albumId: number) {
    try {
      await send('DELETE', `/albums/${albumId}`);
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  /** Confirma e exclui várias faixas; resolve `true` se excluiu. */
  function askDeleteTracks(trackIds: number[]): Promise<boolean> {
    return new Promise((resolve) => {
      const n = trackIds.length;
      setConfirm({
        open: true,
        title: 'Excluir músicas',
        message: `Excluir ${plural(n, 'música', 'músicas')}? Os arquivos também são apagados do aparelho.`,
        onConfirm: async () => {
          setConfirm(null);
          try {
            for (let i = 0; i < trackIds.length; i += 500) {
              await send('POST', '/tracks/delete', { trackIds: trackIds.slice(i, i + 500) });
            }
            resolve(true);
          } catch (err) {
            setError(errorMessage(err));
            resolve(false);
          }
          load();
        },
        onCancel: () => {
          setConfirm(null);
          resolve(false);
        },
      });
    });
  }

  function askDeleteAlbum(a: AlbumDto) {
    setConfirm({
      open: true,
      title: 'Excluir álbum',
      message: `Excluir o álbum "${a.title}"? Todas as faixas dele são apagadas do aparelho.`,
      onConfirm: async () => {
        setConfirm(null);
        await deleteAlbum(a.id);
      },
    });
  }

  const [pendingTrack, setPendingTrack] = useState<TrackDto | null>(null);

  const readyTracks = (library?.tracks ?? []).filter((t) => t.downloadStatus === 'ready');
  const readyTrackIds = readyTracks.map((t) => String(t.id));

  const allAlbums = library?.albums ?? [];
  const allTracks = library?.tracks ?? [];

  // Listas dos modos Playlists / Álbuns / Músicas já com o filtro de texto aplicado.
  const filtering = view !== 'home' && query.trim() !== '';
  const shownPlaylists = filtering ? playlists.filter((p) => matchesText(query, p.name, p.description)) : playlists;
  const shownAlbums = filtering ? allAlbums.filter((a) => matchesText(query, a.title, a.artistName)) : allAlbums;
  const shownTracks = filtering
    ? readyTracks.filter((t) => matchesText(query, t.title, t.artistName, t.albumTitle))
    : readyTracks;
  const noMatch = <p className="muted">Nada encontrado para "{query.trim()}".</p>;

  /** "Ver todos (N)": abre o filtro da seção (sempre que ela tem itens, mesmo sem corte pelo limite). */
  function seeAll(total: number, mode: LibraryMode) {
    if (total === 0) return undefined;
    return (
      <button className="see-all" onClick={() => setView(mode)}>
        Ver todos ({total})
      </button>
    );
  }

  function renderPlaylists(items: PlaylistSummary[]) {
    if (playlists.length === 0) return <p className="muted">Nenhuma playlist ainda.</p>;
    if (layout === 'list') return <PlaylistList playlists={items} onOpen={(id) => go({ kind: 'playlist', id })} />;
    return (
      <div className="cards">
        {items.map((p) => (
          <button key={p.id} className="card" onClick={() => go({ kind: 'playlist', id: p.id })}>
            <PlaylistCover covers={p.covers} />
            <div>{p.name}</div>
            <div className="muted">{plural(p.trackCount, 'faixa', 'faixas')}</div>
          </button>
        ))}
      </div>
    );
  }

  function albumTrackIds(albumId: number): string[] {
    return (library?.tracks ?? [])
      .filter((t) => t.albumId === albumId && t.downloadStatus === 'ready')
      .map((t) => String(t.id));
  }

  function greeting(): string {
    const hour = new Date().getHours();
    if (hour < 12) return 'Bom dia';
    if (hour < 18) return 'Boa tarde';
    return 'Boa noite';
  }

  function askDeleteTrack(trackId: number) {
    const t = library?.tracks.find((x) => x.id === trackId) ?? null;
    if (!t) return;
    setPendingTrack(t);
    setConfirm({
      open: true,
      title: 'Excluir música',
      message: `Excluir "${t.title}"?`,
      onConfirm: async () => {
        setConfirm(null);
        setPendingTrack(null);
        await deleteTrack(t.id);
      },
    });
  }

  return (
    <section>
      <div className="home-hero">
        <div>
          <div className="muted">Início</div>
          <h1>{greeting()}</h1>
          <p className="muted">
            {library
              ? `${plural(library.albums.length, 'álbum', 'álbuns')} · ${plural(library.tracks.length, 'música', 'músicas')}${
                  playlists.length > 0 ? ` · ${plural(playlists.length, 'playlist', 'playlists')}` : ''
                }`
              : 'Carregando…'}
            {usage && (
              <>
                <br />
                {fmtBytes(usage.bytes)} usados ({plural(usage.trackCount, 'música baixada', 'músicas baixadas')})
              </>
            )}
          </p>
        </div>
        <div className="actions">
          <button
            className="primary"
            disabled={readyTrackIds.length === 0}
            onClick={() => playerControls.playPlaylist(readyTrackIds, false, { kind: 'library' })}
          >
            Tocar tudo
          </button>
          <button
            disabled={readyTrackIds.length === 0}
            onClick={() => playerControls.playPlaylist(readyTrackIds, true, { kind: 'library' })}
          >
            Aleatório
          </button>
        </div>
      </div>

      {error && <p className="error">{error}</p>}

      {/* Cada filtro numa linha só, com rolagem horizontal (no celular os chips não quebram linha). */}
      <div className="filter-row" role="group" aria-label="Filtrar por gênero">
        <span className="muted">Gêneros:</span>
        <button className={`badge ${genre === '' ? 'active' : ''}`} onClick={() => setGenre('')}>
          Todos
        </button>
        {genres.map((g) => (
          <button
            key={g.id}
            className={`badge ${genre === g.id ? 'active' : ''}`}
            onClick={() => setGenre(g.id)}
          >
            {g.name}
          </button>
        ))}
      </div>
      <div className="filter-row" role="group" aria-label="Visualização">
        <span className="muted">Visualização:</span>
        {VIEW_OPTIONS.map((o) => (
          <button key={o.id} className={`badge ${view === o.id ? 'active' : ''}`} onClick={() => setView(o.id)}>
            {o.label}
          </button>
        ))}
        {view !== 'tracks' && (
          <div className="layout-toggle" role="group" aria-label="Exibir álbuns e playlists como">
            <button
              className={`badge ${layout === 'grid' ? 'active' : ''}`}
              onClick={() => setLayout('grid')}
              aria-pressed={layout === 'grid'}
              title="Exibir em grade"
            >
              ▦ Grade
            </button>
            <button
              className={`badge ${layout === 'list' ? 'active' : ''}`}
              onClick={() => setLayout('list')}
              aria-pressed={layout === 'list'}
              title="Exibir em lista"
            >
              ☰ Lista
            </button>
          </div>
        )}
      </div>

      {view !== 'home' && (
        <div className="search library-filter" role="search">
          <div className="search-input-wrap">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={FILTER_PLACEHOLDER[view]}
              aria-label={FILTER_PLACEHOLDER[view]}
            />
            {query && (
              <button
                type="button"
                className="clear-input"
                onClick={() => setQuery('')}
                aria-label="Limpar filtro"
                title="Limpar filtro"
              >
                ×
              </button>
            )}
          </div>
        </div>
      )}

      {view === 'tracks' ? (
        <>
          <h2>Músicas baixadas{filtering ? ` (${shownTracks.length})` : ''}</h2>
          {library && readyTracks.length === 0 ? (
            <p className="muted">Nenhuma música baixada ainda. Use a busca para importar.</p>
          ) : library && shownTracks.length === 0 ? (
            noMatch
          ) : (
            library && <TrackList tracks={shownTracks} showAlbum onDelete={askDeleteTrack} onDeleteMany={askDeleteTracks} />
          )}
        </>
      ) : view === 'playlists' ? (
        <>
          <h2>Playlists{filtering ? ` (${shownPlaylists.length})` : ''}</h2>
          {playlists.length > 0 && shownPlaylists.length === 0 ? noMatch : renderPlaylists(shownPlaylists)}
        </>
      ) : view === 'albums' ? (
        <>
          <h2>Álbuns baixados{filtering ? ` (${shownAlbums.length})` : ''}</h2>
          {library && library.albums.length === 0 ? (
            <p className="muted">Nenhum álbum baixado ainda.</p>
          ) : library && shownAlbums.length === 0 ? (
            noMatch
          ) : layout === 'list' ? (
            <AlbumList
              albums={shownAlbums}
              albumTrackIds={albumTrackIds}
              currentAlbumId={currentAlbumId}
              playing={playing}
              onOpen={(id) => go({ kind: 'album', id })}
            />
          ) : (
            <div className="cards">
              {shownAlbums.map((a) => {
                const ids = albumTrackIds(a.id);
                const isCurrentAlbum = currentAlbumId === a.id && playing;
                return (
                  <div key={a.id} className="card album-card">
                    <div className="card-cover">
                      <button
                        className="card-cover-btn"
                        onClick={() => go({ kind: 'album', id: a.id })}
                        aria-label={`Abrir álbum ${a.title}`}
                      >
                        {a.coverUrl ? <img src={a.coverUrl} alt="" /> : <div className="card-placeholder">💿</div>}
                      </button>
                      <button
                        className={`cover-play ${isCurrentAlbum ? 'is-pause' : 'is-play'}`}
                        disabled={ids.length === 0}
                        onClick={() => {
                          if (isCurrentAlbum) {
                            playerControls.togglePlay();
                          } else {
                            playerControls.playPlaylist(ids, false, { kind: 'album', id: a.id });
                          }
                        }}
                        aria-label={isCurrentAlbum ? `Pausar álbum ${a.title}` : `Tocar álbum ${a.title}`}
                        title={isCurrentAlbum ? 'Pausar álbum' : 'Tocar álbum'}
                      >
                        {isCurrentAlbum ? '❚❚' : '▶'}
                      </button>
                    </div>
                    <button className="card-content" onClick={() => go({ kind: 'album', id: a.id })}>
                      <div>{a.title}</div>
                      <div className="muted">{a.artistName}</div>
                      <div className="muted">{plural(ids.length, 'faixa', 'faixas')}</div>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <>
          <SectionHeader title="Playlists" action={seeAll(playlists.length, 'playlists')} />
          {renderPlaylists(takeLimit(playlists, limit))}

          {layout === 'list' ? (
            <>
              <SectionHeader title="Álbuns" action={seeAll(allAlbums.length, 'albums')} />
              {library && allAlbums.length === 0 ? (
                <p className="muted">Nenhum álbum baixado ainda.</p>
              ) : (
                <AlbumList
                  albums={takeLimit(allAlbums, limit)}
                  albumTrackIds={albumTrackIds}
                  currentAlbumId={currentAlbumId}
                  playing={playing}
                  onOpen={(id) => go({ kind: 'album', id })}
                />
              )}
            </>
          ) : (
            <AlbumCarousel
              albums={takeLimit(allAlbums, limit)}
              albumTrackIds={albumTrackIds}
              currentAlbumId={currentAlbumId}
              playing={playing}
              onOpen={(id) => go({ kind: 'album', id })}
              action={seeAll(allAlbums.length, 'albums')}
            />
          )}

          <SectionHeader title="Músicas" action={seeAll(allTracks.length, 'tracks')} />
          {library && allTracks.length === 0 ? (
            <p className="muted">Nenhuma música ainda. Use a busca para importar.</p>
          ) : (
            library && (
              <TrackList
                tracks={takeLimit(allTracks, limit)}
                showAlbum
                onDelete={askDeleteTrack}
                onDeleteMany={askDeleteTracks}
              />
            )
          )}
        </>
      )}

      {confirm && (
        <ConfirmModal
          open={confirm.open}
          title={confirm.title}
          message={confirm.message}
          confirmText="Excluir"
          cancelText="Cancelar"
          danger
          onConfirm={confirm.onConfirm}
          onCancel={confirm.onCancel ?? (() => setConfirm(null))}
        />
      )}
    </section>
  );
}
