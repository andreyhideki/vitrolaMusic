import type { TrackDto } from './api';

/**
 * Faixas para as listas "Adicionar músicas" e "Sugestões" da playlist: usa a versão do cache da
 * biblioteca (status de download atual, não o do snapshot da busca) e esconde as que já estão
 * na playlist.
 */
export function playlistCandidates(
  list: TrackDto[],
  byId: Record<string, TrackDto>,
  inPlaylist: Iterable<number>,
): TrackDto[] {
  const skip = new Set(inPlaylist);
  return list.filter((t) => !skip.has(t.id)).map((t) => byId[String(t.id)] ?? t);
}
