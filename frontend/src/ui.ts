import { create } from 'zustand';
import type { ScreenSize } from './useMediaQuery';

const STORAGE_KEY = 'vitrola-ui';

interface UiState {
  /** Preferência do usuário no desktop (persistida). */
  sidebarCollapsed: boolean;
  /** Tamanho de tela atual; definido pelo App via matchMedia. */
  screen: ScreenSize;
  /** Tablet/celular: menu expandido por cima do conteúdo (temporário, não persistido). */
  overlayExpanded: boolean;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setScreen: (screen: ScreenSize) => void;
  collapseOverlay: () => void;
}

function load(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return parsed.sidebarCollapsed === true;
  } catch {
    return false;
  }
}

function save(collapsed: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ sidebarCollapsed: collapsed }));
  } catch {
    // ignora
  }
}

export const useUi = create<UiState>((set, get) => ({
  sidebarCollapsed: load(),
  screen: 'desktop',
  overlayExpanded: false,
  toggleSidebar: () => {
    // No tablet e no celular o menu expande por cima do conteúdo, sem gravar a preferência.
    if (get().screen !== 'desktop') {
      set({ overlayExpanded: !get().overlayExpanded });
      return;
    }
    const next = !get().sidebarCollapsed;
    save(next);
    set({ sidebarCollapsed: next });
  },
  setSidebarCollapsed: (collapsed) => {
    save(collapsed);
    set({ sidebarCollapsed: collapsed });
  },
  setScreen: (screen) => set({ screen, overlayExpanded: false }),
  collapseOverlay: () => set({ overlayExpanded: false }),
}));

/**
 * Estado efetivo de recolhimento: desktop segue a preferência (persistida); tablet e
 * celular ficam na barra de ícones e expandem por cima do conteúdo (`overlayExpanded`).
 */
export function useSidebarCollapsed(): boolean {
  return useUi((s) => (s.screen === 'desktop' ? s.sidebarCollapsed : !s.overlayExpanded));
}
