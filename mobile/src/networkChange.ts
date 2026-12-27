/**
 * Pausa do YouTube (`api/src/services/downloadPause.ts`): o limite vale para a rede em que ele
 * apareceu. Se o aparelho troca entre Wi-Fi, dados móveis e VPN, testa a nova rede sem esperar o
 * fim da pausa. Trocar de um Wi-Fi para outro não é detectado (o Android só diz qual é com a
 * permissão de localização): para isso há o "Tentar agora".
 */
import { refreshDownloadPause } from '../../frontend/src/downloadPause';
import { Vitrola, type NetworkType } from './native';

const CHECK_MS = 3000;
const STORAGE_KEY = 'vitrola.blockedNetworks';

export interface BlockedState {
  /** Fim da última pausa vista: se mudou, o limite apareceu de novo. */
  until: number;
  /** Redes já limitadas ou testadas: cada uma só é testada uma vez, mesmo com a conexão oscilando. */
  networks: NetworkType[];
}

export class NetworkRetry {
  private last: NetworkType = 'none';

  constructor(public state: BlockedState = { until: 0, networks: [] }) {}

  /** Confere a rede durante uma pausa. Devolve true se é hora de testar a rede nova. */
  check(until: number, network: NetworkType): boolean {
    // Só com a mesma rede em duas conferências seguidas: logo após a troca a conexão ainda falha.
    const stable = network === this.last;
    this.last = network;
    if (!stable || network === 'none') return false;

    const { networks } = this.state;
    const known = networks.includes(network);
    if (until !== this.state.until) {
      this.state = { until, networks: known ? networks : [...networks, network] };
      return false;
    }
    if (known) return false;
    this.state = { until, networks: [...networks, network] };
    return true;
  }

  /** A rede voltou a baixar: esquece as redes limitadas. */
  clear(): void {
    this.state = { until: 0, networks: [] };
  }
}

function load(): BlockedState | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '') as BlockedState;
    return Array.isArray(saved.networks) ? saved : undefined;
  } catch {
    return undefined;
  }
}

export function startNetworkRetry(server: {
  pausedUntil: () => number | null;
  isProbing: () => boolean;
  resumeNow: () => void;
}): void {
  const retry = new NetworkRetry(load());
  let busy = false;

  const tick = async () => {
    if (busy) return;
    busy = true;
    const before = retry.state;
    try {
      const until = server.pausedUntil();
      if (until) {
        const { type } = await Vitrola.getNetworkType();
        // A pausa pode ter mudado enquanto o Android respondia.
        if (server.pausedUntil() === until && retry.check(until, type)) {
          console.log(`Rede trocada (${type}): testando os downloads antes do fim da pausa`);
          server.resumeNow();
          void refreshDownloadPause();
        }
      } else if (!server.isProbing() && before.networks.length > 0) {
        retry.clear();
      }
      if (retry.state !== before) localStorage.setItem(STORAGE_KEY, JSON.stringify(retry.state));
    } catch (err) {
      console.error('Falha ao conferir a rede', err);
    } finally {
      busy = false;
    }
  };
  setInterval(() => void tick(), CHECK_MS);
}
