interface Props {
  /** Capas dos álbuns das faixas (até 4, já sem repetição), vindas de `PlaylistSummary.covers`. */
  covers: string[] | undefined;
  /** `card`: quadrado que ocupa a largura do cartão; `thumb`: miniatura das listas. */
  variant?: 'card' | 'thumb';
}

/**
 * Capa da playlist: mosaico 2×2 com 4 capas de álbuns diferentes; com 1 a 3, mostra só a
 * primeira (um mosaico com buracos fica estranho); sem nenhuma, o ícone 🎵.
 */
export function PlaylistCover({ covers, variant = 'card' }: Props) {
  const list = covers ?? [];
  const cls = `playlist-cover ${variant}`;
  if (list.length === 0) return <div className={`${cls} empty`} aria-hidden="true">🎵</div>;
  if (list.length < 4) {
    return (
      <div className={cls} aria-hidden="true">
        <img src={list[0]} alt="" loading="lazy" />
      </div>
    );
  }
  return (
    <div className={`${cls} mosaic`} aria-hidden="true">
      {list.slice(0, 4).map((src) => (
        <img key={src} src={src} alt="" loading="lazy" />
      ))}
    </div>
  );
}
