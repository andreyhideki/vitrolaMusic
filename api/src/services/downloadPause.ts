import { db } from '../db.js';

/**
 * Pausa dos downloads quando o YouTube limita a rede ("Sign in to confirm you're not a bot").
 * O limite vale para todas as músicas, e insistir o prolonga: a fila inteira espera e, no fim da
 * pausa, uma música só testa a rede (`isProbing`). Se o limite continua, a pausa seguinte é maior.
 *
 * Fica na tabela `settings`: fechar e abrir o app não recomeça os pedidos.
 */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
// O limite pode durar dias: as pausas longas deixam uns 2 testes por dia, em vez de 24.
const PAUSES_MS = [15 * MINUTE, 30 * MINUTE, HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR];
const UNTIL = 'downloadPausedUntil';
const LEVEL = 'downloadPauseLevel';

export const PAUSED_MESSAGE = 'O YouTube limitou os pedidos desta rede. Tente de novo mais tarde.';

/** A mensagem de erro do yt-dlp é a do limite de rede? */
export function isBlockedError(message: string): boolean {
  return /confirm you.re not a bot/i.test(message);
}

function read(key: string): number {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return Number(row?.value) || 0;
}

function write(key: string, value: number): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}

/** Fim da pausa (ms desde 1970), ou null se os downloads estão liberados. */
export function pausedUntil(): number | null {
  const until = read(UNTIL);
  const left = until - Date.now();
  if (left <= 0) return null;
  // Mais longe que a pausa atual: o relógio do aparelho mudou.
  const level = Math.min(Math.max(read(LEVEL), 1), PAUSES_MS.length);
  return left <= PAUSES_MS[level - 1] ? until : null;
}

/** A pausa acabou, mas nenhuma música baixou ainda: uma de cada vez, para testar a rede. */
export function isProbing(): boolean {
  return read(LEVEL) > 0;
}

/** O YouTube limitou a rede. Durante uma pausa não muda nada: são pedidos que já estavam em andamento. */
export function pauseDownloads(): void {
  if (pausedUntil()) return;
  const level = Math.min(read(LEVEL) + 1, PAUSES_MS.length);
  const ms = PAUSES_MS[level - 1];
  write(LEVEL, level);
  write(UNTIL, Date.now() + ms);
  console.warn(`YouTube limitou a rede: downloads pausados por ${ms / MINUTE} min`);
}

/** Uma música veio do YouTube: a rede está liberada (se não era de antes da pausa). */
export function downloadSucceeded(): void {
  if (isProbing() && !pausedUntil()) write(LEVEL, 0);
}

/** A pessoa quer tentar agora (ex.: trocou de rede). Se o limite continuar, a próxima pausa é maior. */
export function endPause(): void {
  write(UNTIL, 0);
}
