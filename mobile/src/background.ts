/**
 * Otimização de bateria do Android. Com ela ativa, o sistema (sobretudo MIUI/HyperOS)
 * limita rede e processador do app em segundo plano, e os downloads quase param ao
 * trocar de app, mesmo com o serviço em primeiro plano.
 */
import { App as CapApp } from '@capacitor/app';
import type { BackgroundHooks } from '../../frontend/src/platform';
import { Vitrola } from './native';

const ASKED_KEY = 'vitrola.askedUnrestrictedBackground';

export const androidBackground: BackgroundHooks = {
  async isUnrestricted() {
    return (await Vitrola.getBackgroundStatus()).unrestricted;
  },
  async requestUnrestricted() {
    localStorage.setItem(ASKED_KEY, '1');
    await Vitrola.requestUnrestrictedBackground();
  },
  async openAppSettings() {
    await Vitrola.openAppSettings();
  },
};

/**
 * Na primeira leva de downloads, com o app na tela, pede uma vez a liberação do sistema.
 * Depois disso, só pelas Configurações.
 */
export async function askOnceForDownloads(): Promise<void> {
  if (localStorage.getItem(ASKED_KEY)) return;
  try {
    // Só com o app na tela. O document.visibilityState não serve: em segundo plano o
    // MainActivity mantém o WebView "visível" para os downloads continuarem.
    if (!(await CapApp.getState()).isActive) return;
    if (await androidBackground.isUnrestricted()) {
      localStorage.setItem(ASKED_KEY, '1');
      return;
    }
    await androidBackground.requestUnrestricted();
  } catch (err) {
    console.error('Falha ao pedir para rodar sem restrição em segundo plano', err);
  }
}
