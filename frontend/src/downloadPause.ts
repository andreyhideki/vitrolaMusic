import { create } from 'zustand';
import { api, send } from './api';

interface DownloadStatusResponse {
  /** Fim da pausa (ms desde 1970), ou null se os downloads estão liberados. */
  pausedUntil: number | null;
  /** Músicas esperando a pausa acabar. */
  waiting: number;
}

const POLL_MS = 15_000;

/** Pausa dos downloads quando o YouTube limita a rede (`api/src/services/downloadPause.ts`). */
export const useDownloadPause = create<DownloadStatusResponse>()(() => ({ pausedUntil: null, waiting: 0 }));

export async function refreshDownloadPause(): Promise<void> {
  try {
    useDownloadPause.setState(await api<DownloadStatusResponse>('/downloads/status'));
  } catch {
    // falha temporária: confere de novo no próximo ciclo
  }
}

/** "Tentar agora": encerra a pausa e testa a rede com uma música. */
export async function resumeDownloadsNow(): Promise<void> {
  useDownloadPause.setState(await send<DownloadStatusResponse>('POST', '/downloads/resume'));
}

export function watchDownloadPause(): () => void {
  const check = () => {
    if (document.visibilityState === 'visible') void refreshDownloadPause();
  };
  void refreshDownloadPause();
  // Sempre, mesmo com a tela apagada: o player usa a pausa para escolher a próxima música.
  const timer = setInterval(() => void refreshDownloadPause(), POLL_MS);
  document.addEventListener('visibilitychange', check);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', check);
  };
}

/** Curto de propósito: no celular o aviso divide a largura com o botão. */
export function pauseMessage(pausedUntil: number, now = Date.now()): string {
  const until = new Date(pausedUntil);
  const time = until.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  // A pausa chega a 12 h: pode terminar no dia seguinte.
  const day = until.toDateString() === new Date(now).toDateString() ? '' : 'amanhã ';
  return `O YouTube limitou a rede. Downloads voltam ${day}às ${time}.`;
}
