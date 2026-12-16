import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Histórico do navegador simulado: pilha de estados e posição atual. */
function fakeHistory() {
  const entries: unknown[] = [null];
  let index = 0;
  const listeners: (() => void)[] = [];
  const pop = () => listeners.forEach((fn) => fn());
  const history = {
    get state() {
      return entries[index];
    },
    get length() {
      return entries.length;
    },
    pushState(state: unknown) {
      entries.splice(index + 1);
      entries.push(state);
      index++;
    },
    replaceState(state: unknown) {
      entries[index] = state;
    },
    back() {
      if (index === 0) return;
      index--;
      pop();
    },
  };
  const window = {
    addEventListener: (_: string, fn: () => void) => listeners.push(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.splice(listeners.indexOf(fn), 1),
  };
  return { history, window, entries, index: () => index };
}

let fake: ReturnType<typeof fakeHistory>;

beforeEach(() => {
  vi.resetModules();
  fake = fakeHistory();
  vi.stubGlobal('history', fake.history);
  vi.stubGlobal('window', fake.window);
});
afterEach(() => vi.unstubAllGlobals());

async function load() {
  const back = await import('./backButton');
  const { useNav } = await import('./nav');
  return { ...back, useNav };
}

describe('installBrowserBack', () => {
  it('põe uma guarda por cima da página, só uma vez (inclusive ao recarregar)', async () => {
    const { installBrowserBack } = await load();
    const stop = installBrowserBack();
    expect(fake.entries).toHaveLength(2);
    stop();
    installBrowserBack();
    expect(fake.entries).toHaveLength(2);
  });

  it('voltar do navegador volta uma tela no app e repõe a guarda', async () => {
    const { installBrowserBack, useNav } = await load();
    installBrowserBack();
    useNav.getState().go({ kind: 'search' });
    fake.history.back();
    expect(useNav.getState().view).toEqual({ kind: 'library' });
    expect(fake.index()).toBe(1);
    expect(fake.entries).toHaveLength(2);
  });

  it('sem tela anterior, deixa o navegador sair do app', async () => {
    const { installBrowserBack } = await load();
    installBrowserBack();
    fake.history.back();
    // saiu da guarda e o history.back() extra tentou sair (aqui é a primeira página)
    expect(fake.index()).toBe(0);
  });

  it('repõe a guarda ao trocar de tela depois de ter saído dela', async () => {
    const { installBrowserBack, useNav } = await load();
    installBrowserBack();
    fake.history.back();
    expect(fake.index()).toBe(0);
    useNav.getState().go({ kind: 'search' });
    expect(fake.index()).toBe(1);
  });
});
