import { create } from 'zustand';

const LIMIT_KEY = 'vitrola.homeLimit';
export const HOME_LIMIT_DEFAULT = 10;
export const HOME_LIMIT_MAX = 100;

function loadLimit(): number {
  try {
    const raw = localStorage.getItem(LIMIT_KEY);
    if (raw === null) return HOME_LIMIT_DEFAULT;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 && n <= HOME_LIMIT_MAX ? n : HOME_LIMIT_DEFAULT;
  } catch {
    return HOME_LIMIT_DEFAULT;
  }
}

interface HomePrefsState {
  /** Quantos itens de cada seção (playlists, álbuns, músicas) a visão "Tudo" da Início mostra; 0 = todos. */
  limit: number;
  setLimit: (limit: number) => void;
}

/** Preferências da tela Início, salvas no aparelho (`localStorage`) e aplicadas na hora. */
export const useHomePrefs = create<HomePrefsState>((set) => ({
  limit: loadLimit(),
  setLimit: (limit) => {
    const n = Math.min(HOME_LIMIT_MAX, Math.max(0, Math.round(limit)));
    try {
      localStorage.setItem(LIMIT_KEY, String(n));
    } catch {
      // ignora erros de storage
    }
    set({ limit: n });
  },
}));

/** Os primeiros `limit` itens (todos quando `limit` é 0). */
export function takeLimit<T>(items: T[], limit: number): T[] {
  return limit > 0 ? items.slice(0, limit) : items;
}
