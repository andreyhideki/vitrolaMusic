import { useEffect, useRef } from 'react';
import { useNav } from './nav';

/**
 * "Voltar" do aparelho (APK: botão/gesto voltar do Android; navegador: botão voltar, ver
 * `installBrowserBack`). Primeiro fecha o que está por cima (player do carro, modais,
 * gaveta, menus), do mais recente para o mais antigo; sem nada aberto, volta uma tela no
 * histórico do app, igual ao botão ‹ do topo.
 */
const handlers: { current: () => void }[] = [];

/** Enquanto `active`, o "voltar" do aparelho chama `onBack` (ex.: fechar um modal). */
export function useBackHandler(active: boolean, onBack: () => void): void {
  const ref = useRef(onBack);
  ref.current = onBack;
  useEffect(() => {
    if (!active) return;
    const entry = { current: () => ref.current() };
    handlers.push(entry);
    ensureGuard();
    return () => {
      const i = handlers.lastIndexOf(entry);
      if (i >= 0) handlers.splice(i, 1);
    };
  }, [active]);
}

/** Trata o "voltar". Devolve false se não havia o que fechar nem tela anterior. */
export function handleBack(): boolean {
  const top = handlers[handlers.length - 1];
  if (top) {
    top.current();
    return true;
  }
  return useNav.getState().back();
}

/**
 * Navegador: o botão/gesto "voltar" passa pelo `handleBack()` em vez de sair do app.
 * A navegação do app não usa o histórico do navegador, então fica uma única entrada extra
 * (a "guarda") por cima da página: o "voltar" do navegador a remove (`popstate`), o app
 * trata o "voltar" e repõe a guarda. Sem nada para fechar nem tela anterior, sai de vez
 * (`history.back()`). A guarda volta a ser posta ao trocar de tela ou abrir um modal.
 * Não usar no APK: lá o `backButton` do Capacitor já chama o `handleBack()`.
 */
const GUARD = 'vitrolaBackGuard';
let browserBack = false;

function isGuard(): boolean {
  const state = history.state as Record<string, unknown> | null;
  return state?.[GUARD] === true;
}

function ensureGuard(): void {
  if (browserBack && !isGuard()) history.pushState({ [GUARD]: true }, '');
}

export function installBrowserBack(): () => void {
  if (browserBack) return () => {};
  browserBack = true;
  // Ao recarregar a página o navegador mantém o `history.state`: a guarda já está lá.
  ensureGuard();
  const onPop = () => {
    if (isGuard()) return; // "avançar" de volta para a guarda
    if (handleBack()) ensureGuard();
    else history.back(); // sai do app (na primeira página da aba, não faz nada)
  };
  const unsubscribe = useNav.subscribe((s, prev) => {
    if (s.view !== prev.view) ensureGuard();
  });
  window.addEventListener('popstate', onPop);
  return () => {
    browserBack = false;
    unsubscribe();
    window.removeEventListener('popstate', onPop);
  };
}
