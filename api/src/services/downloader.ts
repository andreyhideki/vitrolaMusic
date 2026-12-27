import fs from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { db } from '../db.js';
import * as repo from '../repo.js';
import { getEffectiveMediaDir, resolveTrackFile } from '../settings.js';
import { externalProvider, isTmpExternal, removeStalePartials } from './external.js';
import { getAudioBitrate, getLoudness } from './audio-meta.js';

export interface TrackForDownload {
  id: number;
  title: string;
  artistName: string;
  /** A pessoa está esperando para ouvir: prefere a busca mais rápida, mesmo que falhe mais. */
  fast?: boolean;
}

/**
 * Fonte de áudio. Recebe a faixa e devolve o caminho de um arquivo local
 * (ou null). Novas fontes entram na lista `providers`.
 */
export interface AudioProvider {
  name: string;
  find(track: TrackForDownload): Promise<string | null>;
}

const AUDIO_EXT = new Set(['.mp3', '.m4a', '.flac', '.ogg', '.opus', '.wav']);

const normalize = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function sanitizeFileName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .trim()
    .replace(/\s+/g, ' ')
    || String(Date.now());
}

/** Procura arquivos na pasta IMPORT_DIR cujo nome contenha título e artista. */
export const localFolderProvider: AudioProvider = {
  name: 'local-folder',
  async find(track) {
    const entries = await fs.readdir(config.importDir, { withFileTypes: true }).catch((): Dirent[] => []);
    const files = entries
      .filter((e) => e.isFile() && AUDIO_EXT.has(path.extname(e.name).toLowerCase()))
      .map((e) => ({ file: path.join(config.importDir, e.name), name: normalize(path.parse(e.name).name) }));

    const title = normalize(track.title);
    const artist = normalize(track.artistName);

    const exact = files.find((f) => f.name.includes(title) && f.name.includes(artist));
    if (exact) return exact.file;

    const byTitle = files.filter((f) => f.name.includes(title));
    return byTitle.length === 1 ? byTitle[0].file : null;
  },
};

const providers: AudioProvider[] = [localFolderProvider, externalProvider];

const CONCURRENCY = 2;
const MAX_ATTEMPTS = 3;
/** Vagas extras para a música que a pessoa mandou tocar (e a próxima da fila). */
const URGENT_EXTRA = 2;
/**
 * Tentativas da música pedida, sem espera entre elas: o YouTube às vezes devolve um link que
 * responde 403, e uma nova extração costuma vir com um link bom.
 */
const MAX_URGENT_ATTEMPTS = 6;
/** Quantas dessas tentativas usam a busca rápida (ver `YT_FAST_ARGS`); as últimas usam a completa. */
const FAST_ATTEMPTS = 4;

/**
 * O YouTube desconfiou da rede ("Sign in to confirm you're not a bot"). Vale para todas as músicas por
 * um tempo: insistir na hora só faz a pessoa esperar e prolonga o bloqueio.
 */
const BLOCKED = /confirm you.re not a bot/i;
const MAX_BLOCKED_ATTEMPTS = 2;

const waiting: number[] = [];
const scheduled = new Set<number>();
/** Faixas pedidas pelo player: furam a fila e tentam de novo na hora. */
const urgent = new Set<number>();
/** Novas tentativas agendadas (espera entre falhas). */
const retryTimers = new Map<number, ReturnType<typeof setTimeout>>();
let active = 0;

async function findSource(track: TrackForDownload): Promise<string | null> {
  for (const provider of providers) {
    const found = await provider.find(track);
    if (found) return found;
  }
  return null;
}

export function enqueueDownload(trackId: number): void {
  const row = repo.getTrackFile(trackId);
  if (!row || row.download_status === 'ready' || scheduled.has(trackId)) return;

  db.prepare("UPDATE tracks SET download_status = 'pending' WHERE id = ?").run(trackId);
  scheduled.add(trackId);
  if (urgent.has(trackId)) waiting.unshift(trackId);
  else waiting.push(trackId);
  pump();
}

/** Baixa agora: a pessoa mandou tocar esta faixa, que ainda não está no aparelho. */
export function downloadNow(trackId: number): void {
  const row = repo.getTrackFile(trackId);
  if (!row || row.download_status === 'ready') return;
  if (urgent.has(trackId) && scheduled.has(trackId)) return;

  urgent.add(trackId);
  console.log(`Download #${trackId} pedido pelo player (na fila: ${waiting.length}, baixando: ${active})`);
  clearTimeout(retryTimers.get(trackId));
  retryTimers.delete(trackId);
  db.prepare('UPDATE tracks SET attempts = 0, error = NULL WHERE id = ?').run(trackId);

  const queued = waiting.indexOf(trackId);
  if (queued >= 0) waiting.splice(queued, 1);
  else if (scheduled.has(trackId)) return; // já está baixando: só passa a tentar de novo na hora
  else db.prepare("UPDATE tracks SET download_status = 'pending' WHERE id = ?").run(trackId);
  scheduled.add(trackId);
  waiting.unshift(trackId);
  pump();
}

function pump(): void {
  while (waiting.length > 0 && active < CONCURRENCY + (urgent.has(waiting[0]) ? URGENT_EXTRA : 0)) {
    const id = waiting.shift()!;
    active++;
    run(id).finally(() => {
      active--;
      scheduled.delete(id);
      pump();
    });
  }
}

async function run(trackId: number): Promise<void> {
  const track = repo.getTrack(trackId);
  if (!track) return;

  db.prepare("UPDATE tracks SET download_status = 'downloading', attempts = attempts + 1 WHERE id = ?").run(trackId);

  // Tempo de cada etapa, no log: mostra onde o download perde tempo (ex.: APK em segundo plano).
  const steps: string[] = [];
  let mark = Date.now();
  const started = mark;
  const step = (name: string) => {
    const now = Date.now();
    steps.push(`${name} ${((now - mark) / 1000).toFixed(1)}s`);
    mark = now;
  };

  try {
    const { attempts: attempt } = db.prepare('SELECT attempts FROM tracks WHERE id = ?').get(trackId) as { attempts: number };
    const fast = urgent.has(trackId) && attempt <= FAST_ATTEMPTS;
    const source = await findSource({ id: trackId, title: track.title, artistName: track.artistName, fast });
    step('fonte');
    if (!source) throw new Error('Nenhuma fonte de áudio encontrada para a faixa');

    const fileName = sanitizeFileName(`${track.artistName} - ${track.albumTitle} - ${track.title}`);
    const dest = path.join(getEffectiveMediaDir(), `${fileName}${path.extname(source).toLowerCase()}`);
    await fs.copyFile(source, dest);
    // A faixa pode ter sido apagada durante o download (ex.: "Apagar tudo"): não deixa arquivo órfão.
    if (!repo.getTrackFile(trackId)) {
      urgent.delete(trackId);
      await fs.rm(dest, { force: true });
      if (isTmpExternal(source)) await fs.rm(source, { force: true });
      return;
    }

    // Se a origem foi um download temporário da fonte externa, remove para não duplicar.
    if (isTmpExternal(source)) {
      await fs.rm(source, { force: true });
    }
    step('cópia');

    const bitrateKbps = await getAudioBitrate(dest);
    step('bitrate');
    const loudnessLufs = await getLoudness(dest);
    step('loudness');

    const done = db.prepare("UPDATE tracks SET download_status = 'ready', file_path = ?, bitrate_kbps = ?, loudness_lufs = ?, error = NULL WHERE id = ?")
      .run(dest, bitrateKbps, loudnessLufs, trackId);
    urgent.delete(trackId);
    // Apagada durante a medição (ex.: "Apagar tudo"): o UPDATE não pegou nenhuma linha, então o arquivo ficou órfão.
    if (done.changes === 0) await fs.rm(dest, { force: true });
    else console.log(`Download #${trackId} pronto em ${((Date.now() - started) / 1000).toFixed(1)}s (${steps.join(', ')}): ${track.title}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro desconhecido';
    const row = db.prepare('SELECT attempts FROM tracks WHERE id = ?').get(trackId) as { attempts: number } | undefined;
    if (!row) {
      urgent.delete(trackId);
      return; // faixa apagada durante o download
    }
    const { attempts } = row;
    const now = urgent.has(trackId);

    const urgentLimit = BLOCKED.test(message) ? MAX_BLOCKED_ATTEMPTS : MAX_URGENT_ATTEMPTS;

    if (attempts < (now ? urgentLimit : MAX_ATTEMPTS)) {
      db.prepare("UPDATE tracks SET download_status = 'pending', error = ? WHERE id = ?").run(message, trackId);
      const retry = () => {
        retryTimers.delete(trackId);
        enqueueDownload(trackId);
      };
      // O setTimeout também deixa o `run()` atual sair da fila antes de entrar de novo.
      retryTimers.set(trackId, setTimeout(retry, now ? 0 : 5000 * attempts));
    } else {
      urgent.delete(trackId);
      db.prepare("UPDATE tracks SET download_status = 'failed', error = ? WHERE id = ?").run(message, trackId);
    }
  }
}

/**
 * Tenta baixar de novo as faixas que não estão no disco (falhas e "prontas" sem arquivo),
 * zerando as tentativas. Faixas `pending` são ignoradas: já estão na fila ou com o timer de backoff
 * armado, e enfileirar de novo abriria uma segunda cadeia de tentativas. Faixas com o arquivo presente também.
 * Devolve os ids enfileirados.
 */
export async function retryDownloads(trackIds: number[]): Promise<number[]> {
  const queued: number[] = [];
  for (const id of trackIds) {
    const row = repo.getTrackFile(id);
    if (!row || scheduled.has(id) || row.download_status === 'pending') continue;
    if (row.download_status === 'ready') {
      const file = row.file_path ? resolveTrackFile(row.file_path) : null;
      const exists = file ? await fs.access(file).then(() => true, () => false) : false;
      if (exists) continue;
    }
    db.prepare("UPDATE tracks SET download_status = 'pending', attempts = 0, error = NULL WHERE id = ?").run(id);
    enqueueDownload(id);
    queued.push(id);
  }
  return queued;
}

/** Esvazia a fila de downloads (os que já estão em andamento terminam e descartam o arquivo). */
export function clearDownloadQueue(): void {
  for (const id of waiting.splice(0)) scheduled.delete(id);
  for (const timer of retryTimers.values()) clearTimeout(timer);
  retryTimers.clear();
  urgent.clear();
}

/** Ao iniciar, retoma downloads que ficaram pendentes ou em andamento. */
export function resumeDownloads(): void {
  db.prepare("UPDATE tracks SET download_status = 'pending' WHERE download_status = 'downloading'").run();
  const rows = db.prepare("SELECT id FROM tracks WHERE download_status = 'pending'").all() as { id: number }[];
  void removeStalePartials()
    .catch((err) => console.error('Falha ao apagar downloads temporários', err))
    .finally(() => rows.forEach((r) => enqueueDownload(r.id)));
}
