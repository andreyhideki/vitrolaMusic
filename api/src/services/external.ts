import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { db } from '../db.js';
import { getEffectiveMediaDir, getSettings, audioQualityArg } from '../settings.js';
import { isBlockedError, pauseDownloads } from './downloadPause.js';
import type { AudioProvider, TrackForDownload } from './downloader.js';

const execFileAsync = promisify(execFile);

const DOWNLOADER_BIN = 'yt-dlp';
const TMP_PREFIX = 'tmp-download-';
const TIMEOUT_MS = 180_000;

/**
 * Clientes do YouTube consultados pelo yt-dlp (os formatos de todos se somam). Só o
 * 'android' não basta: em 12/2026 ele devolvia só o formato 18 (vídeo 360p) para muitos
 * vídeos ("Requested format is not available" no celular) e pedia login a partir do IP do
 * PC. Os clientes padrão do yt-dlp trazem o áudio próprio (ex.: 251, Opus ~128 kbps); o
 * 'android' fica como reserva para restrições do cliente web (SABR).
 */
const YT_EXTRACTOR_ARGS = 'youtube:player_client=default,android';
/**
 * Só o cliente que não exige resolver o desafio JavaScript do YouTube, lento no celular
 * (Redmi Note 10S, 12/2026: ~7 s contra ~30 s). Em troca, dá 403 com mais frequência.
 */
const YT_FAST_ARGS = 'youtube:player_client=visionos';

/** Vídeo já encontrado para a faixa (link direto) ou, na primeira vez, a busca por artista e título. */
function sourceQuery(track: TrackForDownload): string {
  const row = db.prepare('SELECT source_video_id AS id FROM tracks WHERE id = ?').get(track.id) as { id: string | null } | undefined;
  return row?.id ? `https://www.youtube.com/watch?v=${row.id}` : `ytsearch1:${track.artistName} - ${track.title}`;
}

function saveVideoId(trackId: number, videoId: string | null): void {
  db.prepare('UPDATE tracks SET source_video_id = ? WHERE id = ?').run(videoId, trackId);
}

/** Lê o vídeo escolhido na saída do yt-dlp: "[youtube] dQw4w9WgXcQ: Downloading webpage". */
function parseVideoId(line: string): string | null {
  return /^\[youtube\] ([\w-]{11}): /.exec(line.trim())?.[1] ?? null;
}

/** Progresso atual dos downloads em andamento (0-100). */
export const downloadProgress = new Map<number, number>();

/** Áudio original (antes de virar MP3) de um download em andamento. */
export interface PartialAudio {
  /** Nome final; enquanto baixa, os dados estão em `<file>.part`. */
  file: string;
  downloaded: number;
  total: number;
}

/**
 * Downloads que já dá para tocar antes de terminar (usado pelo APK). O registro e o arquivo
 * somem quando o MP3 fica pronto, a não ser que o player esteja usando (`holdPartial`).
 */
export const partialAudio = new Map<number, PartialAudio>();
const heldPartials = new Set<number>();

/** O player vai tocar o áudio original: não apaga quando o download terminar. */
export function holdPartial(trackId: number): void {
  heldPartials.add(trackId);
}

/** O player largou a faixa. Se ela ainda está baixando, o próprio download apaga ao terminar. */
export async function releasePartial(trackId: number): Promise<void> {
  heldPartials.delete(trackId);
  if (!downloadProgress.has(trackId)) await dropPartial(trackId);
}

async function dropPartial(trackId: number): Promise<void> {
  const partial = partialAudio.get(trackId);
  partialAudio.delete(trackId);
  if (partial) await fs.rm(partial.file, { force: true });
}

/** Apaga os originais que sobraram de uma execução anterior (os `.part` ficam: o yt-dlp os continua). */
export async function removeStalePartials(): Promise<void> {
  const dir = getEffectiveMediaDir();
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    if (/^tmp-download-\d+\.(webm|m4a|mp4|opus|ogg)$/.test(e.name)) await fs.rm(path.join(dir, e.name), { force: true });
  }
}

/** Lê a linha de `PROGRESS_TEMPLATE`: "[download]  12.3%|<baixado>|<total>|<arquivo>". */
function parsePartial(line: string): PartialAudio | null {
  const m = /^\[download\][^|]*\|(\d+)\|(\d+)\|(.+)$/.exec(line.trim());
  return m ? { downloaded: Number(m[1]), total: Number(m[2]), file: m[3] } : null;
}

const PROGRESS_TEMPLATE =
  '[download] %(progress._percent_str)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.filename)s';

function tmpPath(trackId: number): string {
  return path.join(getEffectiveMediaDir(), `${TMP_PREFIX}${trackId}.mp3`);
}

async function downloaderAvailable(): Promise<boolean> {
  try {
    await execFileAsync(DOWNLOADER_BIN, ['--version'], { timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Resume o stderr do yt-dlp para uma mensagem curta, sem caminhos internos.
 * O stderr completo vai para o log do servidor; o resumo vai para o banco/cliente.
 */
function summarizeError(stderr: string): string {
  const lines = stderr.split('\n').map((l) => l.trim()).filter(Boolean);
  const line = [...lines].reverse().find((l) => l.startsWith('ERROR:')) ?? lines[lines.length - 1] ?? '';
  return line.replace(/(?:\/[\w.\-]+)+/g, '<caminho>').slice(0, 300);
}

function parsePercent(line: string): number | null {
  const m = /(\d{1,3}(?:\.\d+)?)%/.exec(line);
  if (!m) return null;
  const value = Math.floor(Number(m[1]));
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : null;
}

/**
 * Provider que busca o áudio em uma fonte externa usando a ferramenta de download.
 * A busca usa o título e artista da faixa e converte o resultado para MP3.
 */
export const externalProvider: AudioProvider = {
  name: 'external',
  async find(track: TrackForDownload): Promise<string | null> {
    if (!(await downloaderAvailable())) {
      throw new Error('A ferramenta de download não está instalada ou não está no PATH');
    }

    const query = sourceQuery(track);
    const out = tmpPath(track.id);
    const settings = getSettings();
    const quality = audioQualityArg(settings.audioQuality);

    // Remove arquivo temporário anterior, se existir, para evitar conflitos.
    await fs.rm(out, { force: true });
    downloadProgress.set(track.id, 0);

    try {
      await runDownloader(track.id, out, quality, query, track.fast ? YT_FAST_ARGS : YT_EXTRACTOR_ARGS);
    } catch (err) {
      await fs.rm(out, { force: true });
      downloadProgress.delete(track.id);
      if (!heldPartials.has(track.id)) partialAudio.delete(track.id);
      const message = err instanceof Error ? err.message : String(err);
      // O vídeo continua valendo se o problema foi a rede limitada ou o link (403). Senão (ex.: vídeo
      // removido), a próxima tentativa busca de novo.
      if (!isBlockedError(message) && !message.includes('HTTP Error 403')) saveVideoId(track.id, null);
      throw new Error(`Falha na ferramenta de download: ${message}`);
    }

    downloadProgress.delete(track.id);
    if (!heldPartials.has(track.id)) await dropPartial(track.id);

    try {
      await fs.access(out);
      return out;
    } catch {
      throw new Error('A ferramenta de download não gerou o arquivo de áudio');
    }
  },
};

function runDownloader(trackId: number, out: string, quality: string, query: string, extractorArgs: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const args = [
      '--no-playlist',
      '--extract-audio',
      '--audio-format', 'mp3',
      '--audio-quality', quality,
      '--no-warnings',
      '--geo-bypass',
      '--extractor-args', extractorArgs,
      '--newline',
      '--progress-template', PROGRESS_TEMPLATE,
      // Mantém o áudio original depois da conversão: pode estar tocando (ver `partialAudio`).
      '--keep-video',
      // Explícito por causa do --keep-video: com ele, o yt-dlp baixaria também o vídeo.
      '--format', 'bestaudio/best',
    ];
    args.push('-o', out, query);

    const proc = spawn(DOWNLOADER_BIN, args, { timeout: TIMEOUT_MS });

    let stderr = '';
    let videoId: string | null = null;

    proc.stdout.on('data', (chunk: Buffer) => {
      const lines = chunk.toString().split('\n');
      for (const line of lines) {
        if (!videoId) {
          videoId = parseVideoId(line);
          if (videoId) saveVideoId(trackId, videoId);
        }
        const pct = parsePercent(line);
        if (pct !== null) downloadProgress.set(trackId, pct);
        const partial = parsePartial(line);
        if (partial) partialAudio.set(trackId, partial);
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      if (stderr) console.error(`[yt-dlp] faixa ${trackId}:`, stderr.trim());
      reject(new Error(summarizeError(stderr) || `Ferramenta de download saiu com código ${code}`));
    });
  });
}

/** Indica se um caminho é um temporário gerado por este provider. */
export function isTmpExternal(filePath: string): boolean {
  const name = path.basename(filePath);
  return name.startsWith(TMP_PREFIX);
}

/**
 * Obtém uma URL de stream direto da fonte externa para a faixa.
 * As URLs externas expiram rapidamente; use imediatamente.
 */
export async function getStreamUrl(track: TrackForDownload): Promise<string | null> {
  if (!(await downloaderAvailable())) return null;

  const query = sourceQuery(track);
  const settings = getSettings();
  const quality = audioQualityArg(settings.audioQuality);

  const baseArgs = [
    '--no-playlist',
    '--extract-audio',
    '--audio-format', 'mp3',
    '--audio-quality', quality,
    '--no-warnings',
    '--geo-bypass',
    '--extractor-args', YT_EXTRACTOR_ARGS,
    '-g',
  ];

  try {
    const { stdout } = await execFileAsync(DOWNLOADER_BIN, [...baseArgs, query], { timeout: 60_000 });
    const url = stdout.trim().split('\n')[0];
    return url || null;
  } catch (err) {
    if (isBlockedError(String((err as { stderr?: unknown }).stderr ?? err))) pauseDownloads();
    return null;
  }
}
