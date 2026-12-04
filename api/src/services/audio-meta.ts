import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export async function getAudioBitrate(filePath: string): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-select_streams', 'a:0',
      '-show_entries', 'stream=bit_rate',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath,
    ], { timeout: 15_000 });
    const kbps = Math.round(Number(stdout.trim()) / 1000);
    return Number.isFinite(kbps) && kbps > 0 ? kbps : null;
  } catch {
    return null;
  }
}

/**
 * Mede a loudness integrada (EBU R128, em LUFS) com o filtro `ebur128` do ffmpeg, que só
 * analisa (saída descartada) e imprime um resumo no fim do stderr. Dá o mesmo valor do
 * `loudnorm` (com 1 casa decimal) cerca de 10× mais rápido: o `loudnorm` converte o áudio
 * para 192 kHz por dentro, o que no celular levava mais tempo que o próprio download.
 * `framelog=verbose` esconde o log de cada quadro (o `quiet` não existe no ffmpeg 5.1).
 * Retorna null se a análise falhar.
 */
export async function getLoudness(filePath: string): Promise<number | null> {
  try {
    const { stderr } = await execFileAsync('ffmpeg', [
      '-hide_banner', '-nostats',
      '-i', filePath,
      '-map', 'a:0',
      '-af', 'ebur128=framelog=verbose',
      '-f', 'null', '-',
    ], { timeout: 180_000, maxBuffer: 10 * 1024 * 1024 });
    const match = /Integrated loudness:\s*I:\s*(-?[\d.]+) LUFS/.exec(stderr);
    const lufs = match ? Number(match[1]) : NaN;
    return Number.isFinite(lufs) ? Math.round(lufs * 100) / 100 : null;
  } catch {
    return null;
  }
}
