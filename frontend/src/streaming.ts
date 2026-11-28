import { create } from 'zustand';

interface StreamingState {
  /** Configuração "Tocar sem baixar" (`streamWithoutDownload`): faixas ainda não baixadas tocam por streaming. */
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
}

/**
 * Estado da opção de streaming no frontend. O `App` preenche ao carregar as configurações e o
 * `SettingsModal` ao salvar, então a troca vale na hora (player e botões ▶ das listas).
 */
export const useStreaming = create<StreamingState>((set) => ({
  enabled: false,
  setEnabled: (enabled) => set({ enabled }),
}));

/** A faixa pode tocar: já baixada, ou ainda não baixada com o streaming ligado. */
export function canPlayStatus(status: string | null | undefined, streaming: boolean): boolean {
  return status === 'ready' || (streaming && !!status);
}
