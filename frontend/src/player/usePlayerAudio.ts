import { useEffect } from 'react';
import { send } from '../api';
import { usePlayerStore } from './store';
import { usePlayback } from './playback';
import * as Q from './queue';
import { useNotice } from '../notice';
import type { View } from '../nav';

export interface TrackMeta {
  title: string;
  artist: string;
  album: string;
  coverUrl?: string;
}

export interface PlayerAudioConfig {
  /** true quando o arquivo já foi baixado (downloadStatus === 'ready') ou pode tocar via stream */
  isReady: (trackId: string) => boolean;
  getMeta?: (trackId: string) => TrackMeta | null;
  /** Retorna a URL do áudio. Pode ser síncrona ou assíncrona. */
  streamUrl?: (trackId: string) => string | Promise<string>;
  /** Loudness integrada da faixa em LUFS (null = desconhecida). Usada na normalização. */
  getLoudness?: (trackId: string) => number | null;
}

export interface PlayerSettings {
  /** Segundos de crossfade entre faixas (0 = desativado). */
  crossfadeSeconds: number;
  /** Equaliza o volume entre faixas pela loudness medida. */
  normalizeVolume: boolean;
}

type Advance = (s: Q.QueueState) => Q.Step;

const MAX_SKIPS = 500;
const defaultStreamUrl = (id: string) => `/api/tracks/${id}/stream`;

/**
 * Normalização: alvo de loudness em LUFS. O volume do <audio> não passa de 1,
 * então só é possível abaixar faixas mais altas que o alvo; -16 LUFS equilibra
 * músicas atuais (bem altas) sem deixar o volume geral baixo demais.
 */
const TARGET_LUFS = -16;
/** Loudness assumida para faixas ainda não analisadas (ex.: streaming), típica de músicas atuais. */
const UNKNOWN_LUFS = -11;
/** Limite de atenuação, para faixas muito comprimidas não ficarem quase mudas. */
const MIN_GAIN_DB = -15;

// Dois <audio> para o app inteiro: um toca, o outro entra no crossfade.
let config: PlayerAudioConfig = { isReady: () => true };
let settings: PlayerSettings = { crossfadeSeconds: 0, normalizeVolume: true };
let players: [HTMLAudioElement, HTMLAudioElement] | null = null;
let activeIndex = 0;
let preloader: HTMLAudioElement | null = null;
let masterVolume = 1;
let masterMuted = false;
/** Saída de áudio escolhida no navegador (`setSinkId`); '' = padrão do sistema. */
let sinkId = '';

/** Faixa carregada em cada <audio> (para recalcular a normalização). */
const elTrack = new Map<HTMLAudioElement, string>();
/** Nível do fade de cada <audio>, de 0 a 1 (1 = sem fade). */
const fadeLevel = new Map<HTMLAudioElement, number>();
interface Fade {
  from: number;
  to: number;
  start: number;
  ms: number;
  done?: () => void;
}
const fades = new Map<HTMLAudioElement, Fade>();
let fadeTimer: ReturnType<typeof setInterval> | null = null;

const store = usePlayerStore;

function getPlayers(): [HTMLAudioElement, HTMLAudioElement] {
  if (!players) {
    const make = () => {
      const el = new Audio();
      el.preload = 'auto';
      if (sinkId) el.setSinkId?.(sinkId).catch(() => undefined);
      return el;
    };
    players = [make(), make()];
  }
  return players;
}

/** O <audio> que está tocando a faixa atual. */
function getAudio(): HTMLAudioElement {
  return getPlayers()[activeIndex];
}

/** O <audio> que está terminando um crossfade (se houver). */
function getOutgoing(): HTMLAudioElement {
  return getPlayers()[1 - activeIndex];
}

function normalizationGain(trackId: string | undefined): number {
  if (!settings.normalizeVolume || !trackId) return 1;
  const lufs = config.getLoudness?.(trackId) ?? UNKNOWN_LUFS;
  const db = Math.max(MIN_GAIN_DB, Math.min(0, TARGET_LUFS - lufs));
  return Math.pow(10, db / 20);
}

/** Volume final = volume geral × normalização da faixa × curva do fade. */
function applyVolume(el: HTMLAudioElement) {
  if (masterMuted) {
    el.volume = 0;
    return;
  }
  const level = fadeLevel.get(el) ?? 1;
  // Curva de potência constante: o volume percebido fica estável durante o crossfade.
  const fade = Math.sin((level * Math.PI) / 2);
  el.volume = Math.min(1, Math.max(0, masterVolume * normalizationGain(elTrack.get(el)) * fade));
}

function tickFades() {
  const now = performance.now();
  for (const [el, f] of fades) {
    const t = f.ms > 0 ? Math.min(1, (now - f.start) / f.ms) : 1;
    fadeLevel.set(el, f.from + (f.to - f.from) * t);
    applyVolume(el);
    if (t >= 1) {
      fades.delete(el);
      f.done?.();
    }
  }
  if (fades.size === 0 && fadeTimer !== null) {
    clearInterval(fadeTimer);
    fadeTimer = null;
  }
}

function fadeTo(el: HTMLAudioElement, to: number, ms: number, done?: () => void) {
  fades.set(el, { from: fadeLevel.get(el) ?? 1, to, start: performance.now(), ms, done });
  fadeTimer ??= setInterval(tickFades, 50);
  tickFades();
}

function resetFade(el: HTMLAudioElement, level = 1) {
  fades.delete(el);
  fadeLevel.set(el, level);
  applyVolume(el);
}

function unload(el: HTMLAudioElement) {
  fades.delete(el);
  fadeLevel.set(el, 1);
  elTrack.delete(el);
  el.pause();
  el.removeAttribute('src');
  el.load();
}

/** Interrompe a faixa que estava saindo num crossfade (ex.: usuário pulou ou pausou). */
function stopOutgoing() {
  const out = getOutgoing();
  if (out.getAttribute('src')) unload(out);
}

async function urlFor(id: string): Promise<string> {
  const result = (config.streamUrl ?? defaultStreamUrl)(id);
  return await result;
}

function updateMediaSession(id: string) {
  if (!('mediaSession' in navigator)) return;
  const meta = config.getMeta?.(id);
  if (!meta) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: meta.title,
    artist: meta.artist,
    album: meta.album,
    artwork: meta.coverUrl ? [{ src: meta.coverUrl, sizes: '512x512', type: 'image/jpeg' }] : [],
  });
}

/**
 * Posição e estado para a notificação do navegador (Chrome no Android) e as teclas de mídia
 * do PC: sem isso a notificação não mostra a barra de progresso nem deixa adiantar.
 */
function updateMediaPosition(el: HTMLAudioElement) {
  if (!('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  ms.playbackState = !el.getAttribute('src') ? 'none' : el.paused ? 'paused' : 'playing';
  if (!ms.setPositionState) return;
  const duration = el.duration;
  try {
    if (Number.isFinite(duration) && duration > 0) {
      ms.setPositionState({
        duration,
        position: Math.min(Math.max(el.currentTime, 0), duration),
        playbackRate: el.playbackRate || 1,
      });
    } else {
      ms.setPositionState();
    }
  } catch {
    // posição fora da duração durante a troca de faixa: a próxima atualização corrige
  }
}

let endedNaturally = false;

async function recordPlay(skipped: boolean) {
  const id = store.getState().currentTrackId;
  if (!id) return;
  const el = getAudio();
  const playedSeconds = Math.floor(el.currentTime || 0);
  const durationSeconds = Number.isFinite(el.duration) ? Math.floor(el.duration) : null;
  send('POST', '/plays', {
    trackId: Number(id),
    playedSeconds,
    durationSeconds,
    skipped,
  }).catch(() => {});
}

/** Se o áudio demora mais que isto para ficar disponível, silencia a anterior e mostra "Carregando…". */
const LOADING_AFTER_MS = 250;
/** Falhas seguidas até parar de pular (sem internet, pularia a fila inteira). */
const MAX_LOAD_FAILURES = 3;
let loadFailures = 0;
/** Identifica o carregamento mais recente: respostas de pedidos antigos são descartadas. */
let loadSeq = 0;

function cancelLoading() {
  loadSeq++;
  if (usePlayback.getState().loading) usePlayback.setState({ loading: false });
}

/** A faixa atual não toca: avisa e passa para a próxima, até `MAX_LOAD_FAILURES` seguidas. */
function skipFailed(id: string) {
  const title = config.getMeta?.(id)?.title;
  useNotice.getState().show(title ? `Não foi possível tocar "${title}"` : 'Não foi possível tocar esta música', 'error');
  if (++loadFailures >= MAX_LOAD_FAILURES) {
    loadFailures = 0;
    cancelLoading();
    clearTrack();
    return;
  }
  void playerControls.next();
}

/** Devolve false se a faixa não carregou (falhou ou a pessoa trocou de música no meio). */
async function loadTrack(id: string, autoplay: boolean, fadeInMs = 0): Promise<boolean> {
  endedNaturally = false;
  const el = getAudio();
  cancelLoading();
  const seq = loadSeq;
  const slow = setTimeout(() => {
    if (seq !== loadSeq) return;
    unload(el);
    usePlayback.setState({ loading: true, position: 0, duration: 0, playing: false });
  }, LOADING_AFTER_MS);
  try {
    const url = await urlFor(id);
    if (seq !== loadSeq) return false; // a pessoa já escolheu outra música ou pausou
    usePlayback.setState({ loading: false });
    el.src = url;
    elTrack.set(el, id);
    resetFade(el, fadeInMs > 0 ? 0 : 1);
    updateMediaSession(id);
    if (autoplay) {
      el.play().catch(() => {});
      if (fadeInMs > 0) fadeTo(el, 1, fadeInMs);
      send('POST', `/tracks/${id}/played`).catch(() => {});
    }
    return true;
  } catch (err) {
    console.error(`Falha ao carregar a faixa ${id}:`, err);
    if (seq !== loadSeq) return false;
    usePlayback.setState({ loading: false });
    skipFailed(id);
    return false;
  } finally {
    clearTimeout(slow);
  }
}

function clearTrack() {
  getPlayers().forEach(unload);
  usePlayback.setState({ position: 0, duration: 0, playing: false });
}

/** Pré-carrega a próxima faixa, se ela já estiver pronta. */
async function preloadNext() {
  const { trackId } = Q.next(store.getState());
  if (!trackId || !config.isReady(trackId)) return;
  preloader ??= new Audio();
  preloader.preload = 'auto';
  try {
    preloader.src = await urlFor(trackId);
  } catch {
    // sem pré-carga: a falha é tratada quando chegar a vez da faixa
  }
}

/**
 * Avança a partir de `from` com as funções puras da fila, pulando faixas
 * que ainda não estão prontas. Só o resultado final entra no store.
 */
async function go(from: Q.QueueState, advance: Advance, fadeInMs = 0): Promise<string | null> {
  // Troca manual de faixa durante um crossfade: corta a faixa que estava saindo.
  if (fadeInMs === 0) stopOutgoing();
  if (!endedNaturally) {
    void recordPlay(true);
  }
  endedNaturally = false;

  let step = advance(from);

  for (
    let i = 0;
    i < MAX_SKIPS && step.trackId !== null && !config.isReady(step.trackId);
    i++
  ) {
    const nextStep = advance(step.state);
    if (nextStep.state === step.state) break; // início da lista: não há para onde voltar
    step = nextStep;
  }

  const id = step.trackId !== null && config.isReady(step.trackId) ? step.trackId : null;
  store.setState({ ...step.state, currentTrackId: id });

  if (id) {
    if (!(await loadTrack(id, true, fadeInMs))) return id;
  } else {
    cancelLoading();
    clearTrack();
  }

  void preloadNext();
  return id;
}

/**
 * Chamado a cada `timeupdate`: perto do fim da faixa, começa a próxima no outro
 * <audio> enquanto esta perde volume. Faixas curtas, repeat 'one' e fim da fila
 * seguem o fluxo normal (evento 'ended').
 */
function maybeStartCrossfade(el: HTMLAudioElement) {
  const secs = settings.crossfadeSeconds;
  if (secs <= 0 || el !== getAudio() || el.paused || fades.has(el)) return;
  const duration = el.duration;
  if (!Number.isFinite(duration) || duration < secs * 2 + 1) return;
  const remaining = duration - el.currentTime;
  if (remaining > secs || remaining <= 0.3) return;

  const state = store.getState();
  if (state.repeat === 'one') return;
  const upcoming = Q.next(state).trackId;
  if (!upcoming || !config.isReady(upcoming)) return;

  void recordPlay(false);
  endedNaturally = true;

  const ms = remaining * 1000;
  fadeTo(el, 0, ms, () => unload(el));
  activeIndex = 1 - activeIndex;
  void go(state, Q.next, ms);
}

/** Registra a reprodução da playlist de origem (ordena a lista da Início). */
function markSourcePlayed(source: View | null) {
  if (source?.kind === 'playlist') send('POST', `/playlists/${source.id}/played`).catch(() => {});
}

/** Ações do player. Use estas funções na interface (elas tocam o áudio). */
export const playerControls = {
  playPlaylist(trackIds: string[], shuffle: boolean, source: View | null = null): Promise<string | null> {
    store.setState({ source });
    markSourcePlayed(source);
    return go(Q.startPlaylist(store.getState(), trackIds, shuffle), Q.next);
  },

  /** Toca a partir de um índice, em ordem sequencial. */
  playFrom(trackIds: string[], index: number, source: View | null = null): Promise<string | null> {
    store.setState({ source });
    markSourcePlayed(source);
    const started = Q.startPlaylist(store.getState(), trackIds, false);
    return go({ ...started, cursor: index - 1 }, Q.next);
  },

  next(): Promise<string | null> {
    return go(store.getState(), Q.next);
  },

  previous(): Promise<string | null> {
    return go(store.getState(), Q.previous);
  },

  /** Chamado pelo evento 'ended' do <audio>. */
  async ended(): Promise<string | null> {
    const s = store.getState();
    if (s.repeat === 'one' && s.currentTrackId) {
      const el = getAudio();
      el.currentTime = 0;
      el.play().catch(() => {});
      return s.currentTrackId;
    }
    return go(s, Q.next);
  },

  async togglePlay(): Promise<void> {
    if (usePlayback.getState().loading) return; // já vai tocar assim que chegar
    const el = getAudio();
    if (!el.getAttribute('src')) {
      // Após recarregar a página, a faixa atual existe mas o src ainda não foi carregado.
      const id = store.getState().currentTrackId;
      if (id && config.isReady(id)) await loadTrack(id, true);
      return;
    }
    if (el.paused) el.play().catch(() => {});
    else playerControls.pause();
  },

  /** Para tudo e esvazia a fila (ex.: depois de apagar a biblioteca). */
  reset(): void {
    stopOutgoing();
    cancelLoading();
    endedNaturally = true; // não registra a faixa interrompida como pulada
    clearTrack();
    const { shuffle, repeat } = store.getState();
    store.setState({ ...Q.createQueue(), shuffle, repeat, currentTrackId: null, source: null });
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
    }
  },

  play(): void {
    const el = getAudio();
    if (el.getAttribute('src')) el.play().catch(() => {});
    else void playerControls.togglePlay();
  },

  pause(): void {
    stopOutgoing();
    cancelLoading();
    const el = getAudio();
    // Pausar no meio do fade de entrada: volta ao volume cheio ao retomar.
    if (fades.has(el)) resetFade(el, 1);
    el.pause();
  },

  seek(seconds: number): void {
    getAudio().currentTime = seconds;
  },

  setVolume(volume: number): void {
    masterVolume = volume;
    masterMuted = volume === 0;
    getPlayers().forEach(applyVolume);
  },

  /**
   * Manda o som para outra saída (navegador com `setSinkId`). Vale para os dois <audio>,
   * senão o crossfade tocaria a próxima faixa na saída antiga.
   */
  async setOutputDevice(id: string): Promise<void> {
    sinkId = id;
    await Promise.all(getPlayers().map((el) => el.setSinkId?.(id)));
  },

  /** Aplica as configurações de crossfade/normalização (vindas de /api/settings). */
  configure(next: Partial<PlayerSettings>): void {
    settings = { ...settings, ...next };
    getPlayers().forEach(applyVolume);
  },

  setShuffle(enabled: boolean): void {
    store.setState(Q.setShuffle(store.getState(), enabled));
    preloadNext();
  },

  cycleRepeat(): void {
    store.setState({ repeat: Q.nextRepeat(store.getState().repeat) });
    preloadNext();
  },

  playNext(trackId: string): void {
    store.setState(Q.playNext(store.getState(), trackId));
    preloadNext();
  },

  addToQueue(trackId: string): void {
    store.setState(Q.addToQueue(store.getState(), trackId));
    preloadNext();
  },
};

/** Monta o áudio e os listeners. Use uma única vez, no componente raiz. */
export function usePlayerAudio(cfg: PlayerAudioConfig) {
  useEffect(() => {
    config = cfg;
  }, [cfg]);

  useEffect(() => {
    const cleanups = getPlayers().map((el) => {
      // Só o <audio> ativo conversa com a interface; o outro está saindo num crossfade.
      const isActive = () => el === getAudio();

      const sync = () => {
        if (!isActive()) return;
        usePlayback.setState({
          position: el.currentTime,
          duration: Number.isFinite(el.duration) ? el.duration : 0,
          playing: !el.paused,
        });
      };
      const onTime = () => {
        sync();
        if (isActive() && el.currentTime > 0) loadFailures = 0;
        maybeStartCrossfade(el);
      };

      // Faixa com erro de reprodução (ou removida do servidor): pula para a próxima.
      const onError = () => {
        const id = elTrack.get(el);
        if (isActive() && el.getAttribute('src') && id) skipFailed(id);
      };
      const onEnded = () => {
        if (!isActive()) return;
        void recordPlay(false);
        endedNaturally = true;
        void playerControls.ended();
      };

      const events: [keyof HTMLMediaElementEventMap, () => void][] = [
        ['ended', onEnded],
        ['error', onError],
        ['timeupdate', onTime],
        ['durationchange', sync],
        ['play', sync],
        ['pause', sync],
      ];
      const onSessionChange = () => {
        if (isActive()) updateMediaPosition(el);
      };
      const sessionEvents: (keyof HTMLMediaElementEventMap)[] = [
        'play', 'pause', 'seeked', 'durationchange', 'ratechange', 'emptied',
      ];
      sessionEvents.forEach((name) => events.push([name, onSessionChange]));
      events.forEach(([name, fn]) => el.addEventListener(name, fn));
      return () => events.forEach(([name, fn]) => el.removeEventListener(name, fn));
    });

    if ('mediaSession' in navigator) {
      const ms = navigator.mediaSession;
      ms.setActionHandler('play', () => playerControls.play());
      ms.setActionHandler('pause', () => playerControls.pause());
      ms.setActionHandler('nexttrack', () => {
        playerControls.next();
      });
      ms.setActionHandler('previoustrack', () => {
        playerControls.previous();
      });
      const trySet = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
        try {
          ms.setActionHandler(action, handler);
        } catch {
          // navegador sem suporte a esta ação
        }
      };
      const seekBy = (delta: number) => {
        const el = getAudio();
        if (!el.getAttribute('src')) return;
        const end = Number.isFinite(el.duration) ? el.duration : Infinity;
        playerControls.seek(Math.min(Math.max(el.currentTime + delta, 0), end));
      };
      trySet('seekto', (d) => {
        if (d.seekTime == null) return;
        const el = getAudio();
        if (d.fastSeek && 'fastSeek' in el) el.fastSeek(d.seekTime);
        else playerControls.seek(d.seekTime);
      });
      trySet('seekbackward', (d) => seekBy(-(d.seekOffset ?? 10)));
      trySet('seekforward', (d) => seekBy(d.seekOffset ?? 10));
    }

    return () => cleanups.forEach((fn) => fn());
  }, []);
}
