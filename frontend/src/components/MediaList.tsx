import type { AlbumDto, PlaylistSummary } from '../api';
import { PlaylistCover } from './PlaylistCover';
import { playerControls } from '../player/usePlayerAudio';

/** Forma de mostrar álbuns e playlists na Início: cartões grandes ou lista com capa pequena. */
export type HomeLayout = 'grid' | 'list';

const LAYOUT_KEY = 'vitrola.homeLayout';

export function loadHomeLayout(): HomeLayout {
  try {
    // Padrão: lista (só fica em grade se o usuário escolheu).
    return localStorage.getItem(LAYOUT_KEY) === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
}

export function saveHomeLayout(layout: HomeLayout) {
  try {
    localStorage.setItem(LAYOUT_KEY, layout);
  } catch {
    // ignora erros de storage
  }
}

interface AlbumListProps {
  albums: AlbumDto[];
  albumTrackIds: (albumId: number) => string[];
  currentAlbumId?: number;
  playing: boolean;
  onOpen: (id: number) => void;
}

/** Álbuns em lista: capa pequena, título, artista e botão de tocar/pausar. */
export function AlbumList({ albums, albumTrackIds, currentAlbumId, playing, onOpen }: AlbumListProps) {
  return (
    <ul className="media-list">
      {albums.map((a) => {
        const ids = albumTrackIds(a.id);
        const isCurrentAlbum = currentAlbumId === a.id && playing;
        return (
          <li key={a.id} className={`media-row ${currentAlbumId === a.id ? 'playing' : ''}`}>
            <button className="media-row-main" onClick={() => onOpen(a.id)} aria-label={`Abrir álbum ${a.title}`}>
              {a.coverUrl ? <img src={a.coverUrl} alt="" loading="lazy" /> : <span className="media-row-thumb">💿</span>}
              <span className="media-row-text">
                <span className="media-row-title">{a.title}</span>
                <span className="muted">
                  {a.artistName} · {ids.length} faixa{ids.length !== 1 ? 's' : ''}
                </span>
              </span>
            </button>
            <button
              className={`media-row-play ${isCurrentAlbum ? 'is-pause' : 'is-play'}`}
              disabled={ids.length === 0}
              onClick={() => {
                if (isCurrentAlbum) playerControls.togglePlay();
                else playerControls.playPlaylist(ids, false, { kind: 'album', id: a.id });
              }}
              aria-label={isCurrentAlbum ? `Pausar álbum ${a.title}` : `Tocar álbum ${a.title}`}
              title={isCurrentAlbum ? 'Pausar álbum' : 'Tocar álbum'}
            >
              {isCurrentAlbum ? '❚❚' : '▶'}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Playlists em lista: mosaico pequeno das capas, nome e número de faixas. */
export function PlaylistList({ playlists, onOpen }: { playlists: PlaylistSummary[]; onOpen: (id: number) => void }) {
  return (
    <ul className="media-list">
      {playlists.map((p) => (
        <li key={p.id} className="media-row">
          <button className="media-row-main" onClick={() => onOpen(p.id)} aria-label={`Abrir playlist ${p.name}`}>
            <PlaylistCover covers={p.covers} variant="thumb" />
            <span className="media-row-text">
              <span className="media-row-title">{p.name}</span>
              <span className="muted">
                {p.trackCount} faixa{p.trackCount !== 1 ? 's' : ''}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
