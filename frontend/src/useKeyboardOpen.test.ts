/**
 * O ambiente do vitest é `node` (sem jsdom): o React e o DOM são simulados à mão. O que se valida é a
 * regra do hook (campo de texto focado + área visível encolhida > 150px), não o React em si.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let state: boolean;
let cleanup: (() => void) | undefined;
const setState = vi.fn((v: boolean) => void (state = v));
vi.mock('react', () => ({
  useState: (init: boolean) => [state ?? init, setState],
  useEffect: (fn: () => (() => void) | void) => void (cleanup = fn() as (() => void) | undefined),
}));

class FakeEl {}
class FakeInput extends FakeEl {
  type = 'text';
  readOnly = false;
}
class FakeTextArea extends FakeEl {
  readOnly = false;
}
class FakeHtml extends FakeEl {
  isContentEditable = false;
}

type Listener = () => void;
function target() {
  const l = new Map<string, Set<Listener>>();
  return {
    height: 800,
    addEventListener: (t: string, f: Listener) => void (l.get(t) ?? l.set(t, new Set()).get(t)!).add(f),
    removeEventListener: (t: string, f: Listener) => void l.get(t)?.delete(f),
    fire: (t: string) => l.get(t)?.forEach((f) => f()),
    count: () => [...l.values()].reduce((n, s) => n + s.size, 0),
  };
}

let doc: ReturnType<typeof target> & { activeElement: unknown };
let vv: ReturnType<typeof target>;
let win: ReturnType<typeof target> & { innerWidth: number; innerHeight: number };
let orient: string;
const frames: (() => void)[] = [];

async function load() {
  vi.resetModules();
  const { useKeyboardOpen } = await import('./useKeyboardOpen');
  return useKeyboardOpen;
}
/** Roda o frame agendado (requestAnimationFrame simulado). */
const flush = () => frames.splice(0).forEach((f) => f());
const focus = (el: unknown) => {
  doc.activeElement = el;
  doc.fire('focusin');
  flush();
};
const resizeTo = (h: number) => {
  vv.height = h;
  vv.fire('resize');
  flush();
};

beforeEach(() => {
  state = false;
  setState.mockClear();
  frames.length = 0;
  doc = { ...target(), activeElement: null };
  vv = target();
  vv.height = 800;
  win = { ...target(), innerWidth: 400, innerHeight: 800 };
  orient = 'portrait-primary';
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', Object.assign(win, { visualViewport: vv }));
  vi.stubGlobal('screen', { get orientation() { return { type: orient }; } });
  vi.stubGlobal('HTMLInputElement', FakeInput);
  vi.stubGlobal('HTMLTextAreaElement', FakeTextArea);
  vi.stubGlobal('HTMLElement', FakeHtml);
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f));
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => {
  cleanup?.();
  vi.unstubAllGlobals();
});

describe('useKeyboardOpen', () => {
  it('desabilitado (desktop com mouse): nunca fica aberto, nem com campo focado e viewport menor', async () => {
    const hook = await load();
    hook(false);
    focus(new FakeInput());
    resizeTo(300);
    expect(state).toBe(false);
    expect(doc.count()).toBe(0); // nem ouve eventos
  });

  it('campo de texto focado + viewport encolhido > 150px = aberto', async () => {
    const hook = await load();
    hook(true);
    focus(new FakeInput());
    expect(state).toBe(false); // focou, mas a área ainda não encolheu
    resizeTo(450);
    expect(state).toBe(true);
  });

  it('fechar o teclado pelo "voltar" (campo continua focado, altura volta): player reaparece', async () => {
    const hook = await load();
    hook(true);
    focus(new FakeInput());
    resizeTo(450);
    expect(state).toBe(true);
    resizeTo(800);
    expect(state).toBe(false);
  });

  it('tirar o foco do campo com a área ainda encolhida: não conta como aberto', async () => {
    const hook = await load();
    hook(true);
    focus(new FakeInput());
    resizeTo(450);
    doc.activeElement = null;
    doc.fire('focusout');
    flush();
    expect(state).toBe(false);
  });

  it('encolher sem campo focado (barra de endereço do Chrome, ~56px; ou 300px) não abre', async () => {
    const hook = await load();
    hook(true);
    resizeTo(744);
    expect(state).toBe(false);
    focus(new FakeInput());
    expect(state).toBe(false);
    resizeTo(744 - 100); // 100px < limiar
    expect(state).toBe(false);
  });

  it('limiar: exatamente 150px não abre, 151px abre', async () => {
    const hook = await load();
    hook(true);
    focus(new FakeInput());
    resizeTo(650);
    expect(state).toBe(false);
    resizeTo(649);
    expect(state).toBe(true);
  });

  it('só campos de texto contam: checkbox, botão, range e readOnly não', async () => {
    const hook = await load();
    hook(true);
    for (const type of ['checkbox', 'button', 'range', 'radio', 'file', 'submit']) {
      const el = new FakeInput();
      el.type = type;
      focus(el);
      resizeTo(400);
      expect(state, type).toBe(false);
      resizeTo(800);
    }
    const ro = new FakeInput();
    ro.readOnly = true;
    focus(ro);
    resizeTo(400);
    expect(state).toBe(false);
  });

  it('search, textarea e contenteditable abrem', async () => {
    const hook = await load();
    hook(true);
    const search = new FakeInput();
    search.type = 'search';
    const editable = new FakeHtml();
    editable.isContentEditable = true;
    for (const el of [search, new FakeTextArea(), editable]) {
      focus(el);
      resizeTo(400);
      expect(state).toBe(true);
      focus(null);
      resizeTo(800);
      expect(state).toBe(false);
    }
  });

  it('girar a tela com o teclado aberto recomeça a referência (player não fica escondido por engano)', async () => {
    const hook = await load();
    hook(true);
    focus(new FakeInput());
    resizeTo(450);
    expect(state).toBe(true);
    orient = 'landscape-primary';
    resizeTo(350); // paisagem: altura menor e nova referência
    expect(state).toBe(false);
  });

  it('sem visualViewport usa innerHeight', async () => {
    (win as any).visualViewport = undefined;
    const hook = await load();
    hook(true);
    focus(new FakeInput());
    win.innerHeight = 400;
    win.fire('resize');
    flush();
    expect(state).toBe(true);
  });

  it('o cleanup remove todos os ouvintes', async () => {
    const hook = await load();
    hook(true);
    expect(doc.count() + vv.count() + win.count()).toBeGreaterThan(0);
    cleanup?.();
    cleanup = undefined;
    expect(doc.count() + vv.count() + win.count()).toBe(0);
  });
});
