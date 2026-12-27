import { useEffect, useState } from 'react';
import { api, AppSettings, TrackDto } from './api';
import { useLibrary } from './library';
import { useNav, View } from './nav';
import { useSidebarCollapsed, useUi } from './ui';
import { TOUCH_QUERY, useMediaQuery, useScreenSize } from './useMediaQuery';
import { useKeyboardOpen } from './useKeyboardOpen';
import { usePlayerStore } from './player/store';
import { PlayerAudioConfig, playerControls, usePlayerAudio } from './player/usePlayerAudio';
import { useTheme } from './theme';
import { platform } from './platform';
import { useStreaming } from './streaming';
import { refreshDownloadPause, useDownloadPause, watchDownloadPause } from './downloadPause';
import { takeTokenFromUrl, useAuth } from './auth';
import { LoginView } from './views/LoginView';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { PlayerBar } from './components/PlayerBar';
import { CarPlayer } from './components/CarPlayer';
import { startCarDetection } from './carMode';
import { PwaReloadPrompt } from './components/PwaReloadPrompt';
import { NoticeContainer } from './components/NoticeContainer';
import { DownloadPauseBanner } from './components/DownloadPauseBanner';
import { LibraryView } from './views/LibraryView';
import { SearchView } from './views/SearchView';
import { AlbumView } from './views/AlbumView';
import { PlaylistsView } from './views/PlaylistsView';
import { PlaylistView } from './views/PlaylistView';
import { ArtistView } from './views/ArtistView';
import { AlbumPreviewView } from './views/AlbumPreviewView';
import { AnalyticsView } from './views/AnalyticsView';

function Main({ view }: { view: View }) {
  switch (view.kind) {
    case 'library':
      return <LibraryView />;
    case 'search':
      return <SearchView />;
    case 'album':
      return <AlbumView id={view.id} />;
    case 'albumPreview':
      return <AlbumPreviewView catalogId={view.catalogId} />;
    case 'playlistPreview':
      return <AlbumPreviewView key={`p${view.catalogId}`} catalogId={view.catalogId} type="playlist" />;
    case 'playlists':
      return <PlaylistsView />;
    case 'playlist':
      return <PlaylistView id={view.id} />;
    case 'artist':
      return <ArtistView id={view.id} />;
    case 'analytics':
      return <AnalyticsView />;
  }
}

export function App() {
  const theme = useTheme((s) => s.theme);
  const status = useAuth((s) => s.status);
  const [loginError, setLoginError] = useState('');

  useEffect(() => {
    document.body.classList.remove('theme-dark', 'theme-light');
    document.body.classList.add(`theme-${theme}`);
  }, [theme]);

  useEffect(() => {
    const { check, login } = useAuth.getState();
    const fromUrl = takeTokenFromUrl();
    if (!fromUrl) {
      void check();
      return;
    }
    login(fromUrl).catch((err) => {
      setLoginError(err instanceof Error ? err.message : String(err));
      void check();
    });
  }, []);

  if (status === 'unknown') return null;
  if (status === 'unauthenticated') return <LoginView initialError={loginError} />;
  return <AuthenticatedApp />;
}

function AuthenticatedApp() {
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  useEffect(() => {
    api<AppSettings>('/settings')
      .then((s) => {
        useStreaming.getState().setEnabled(s.streamWithoutDownload);
        playerControls.configure({ crossfadeSeconds: s.crossfadeSeconds, normalizeVolume: s.normalizeVolume });
        setSettingsLoaded(true);
      })
      .catch(() => setSettingsLoaded(true));

    const id = usePlayerStore.getState().currentTrackId;
    if (id && !useLibrary.getState().byId[id]) {
      api<TrackDto>(`/tracks/${id}`)
        .then((t) => useLibrary.getState().upsert([t]))
        .catch(() => {});
    }
  }, []);

  const playerConfig: PlayerAudioConfig = {
    isReady: (id) => {
      const track = useLibrary.getState().byId[id];
      if (track?.downloadStatus === 'ready') return true;
      // Na pausa do YouTube, só o que já está baixado toca: o player pula o resto.
      return useStreaming.getState().enabled && !useDownloadPause.getState().pausedUntil;
    },
    getMeta: (id) => {
      const t = useLibrary.getState().byId[id];
      if (!t) return null;
      return {
        title: t.title,
        artist: t.artistName,
        album: t.albumTitle,
        coverUrl: t.coverUrl ?? undefined,
      };
    },
    getLoudness: (id) => {
      const track = useLibrary.getState().byId[id];
      return track?.downloadStatus === 'ready' ? track.loudnessLufs : null;
    },
    streamUrl: (id) => {
      const track = useLibrary.getState().byId[id];
      const url = track?.downloadStatus !== 'ready' && useStreaming.getState().enabled
        ? `/api/tracks/${id}/stream-url`
        : `/api/tracks/${id}/stream`;
      if (!platform.resolveStreamUrl) return url;
      return Promise.resolve(platform.resolveStreamUrl(id, url)).catch(async (err: unknown) => {
        // Se foi o limite do YouTube, o player já precisa saber antes de escolher a próxima.
        await refreshDownloadPause();
        throw err;
      });
    },
  };

  usePlayerAudio(playerConfig);
  const view = useNav((s) => s.view);
  const screen = useScreenSize();
  const sidebarCollapsed = useSidebarCollapsed();
  // Telas de toque: com o teclado aberto o player some (senão sobe junto e cobre a tela). Não dá
  // para usar só a largura: o tablet em paisagem pode cair no layout de desktop.
  const touch = useMediaQuery(TOUCH_QUERY);
  const keyboardOpen = useKeyboardOpen(screen !== 'desktop' || touch);

  useEffect(() => {
    useUi.getState().setScreen(screen);
  }, [screen]);

  // APK: abre o player do carro quando o Bluetooth do carro conecta.
  useEffect(() => startCarDetection(), []);

  useEffect(() => watchDownloadPause(), []);

  if (!settingsLoaded) return null;

  return (
    <div
      className={`app screen-${screen} ${sidebarCollapsed ? 'sidebar-collapsed' : ''} ${keyboardOpen ? 'keyboard-open' : ''}`}
    >
      <Sidebar />
      <div className="main-area">
        <Header />
        <DownloadPauseBanner />
        <main>
          <Main view={view} />
        </main>
      </div>
      <PlayerBar />
      <CarPlayer />
      <PwaReloadPrompt />
      <NoticeContainer />
    </div>
  );
}
