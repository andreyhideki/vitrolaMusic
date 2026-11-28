import { useEffect, useState } from 'react';
import { useNav } from '../nav';
import { useSidebarCollapsed, useUi } from '../ui';
import { BUY_ME_A_COFFEE_URL } from '../config';
import { SettingsModal } from './SettingsModal';
import { Chevron } from './Chevron';
import { useBackHandler } from '../backButton';

const MENU = [
  { kind: 'library' as const, label: 'Início', icon: '🏠' },
  { kind: 'search' as const, label: 'Buscar', icon: '🔍' },
  { kind: 'playlists' as const, label: 'Playlists', icon: '🎵' },
];

export function Sidebar() {
  const view = useNav((s) => s.view);
  const go = useNav((s) => s.go);
  const inPlaylists = view.kind === 'playlists' || view.kind === 'playlist';
  const [settingsOpen, setSettingsOpen] = useState(false);
  const collapsed = useSidebarCollapsed();
  const toggleSidebar = useUi((s) => s.toggleSidebar);
  const screen = useUi((s) => s.screen);
  // Tablet/celular com o menu aberto: fica por cima da página (a barra de ícones não muda de largura).
  const overlay = screen !== 'desktop' && !collapsed;
  const collapseOverlay = useUi((s) => s.collapseOverlay);

  // Recolhe ao navegar, com Esc e com o "voltar" do aparelho.
  useEffect(() => {
    collapseOverlay();
  }, [view, collapseOverlay]);
  useBackHandler(overlay, collapseOverlay);
  useSwipeToggle(screen !== 'desktop', overlay);
  useEffect(() => {
    if (!overlay) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && collapseOverlay();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overlay, collapseOverlay]);

  return (
    <>
    {overlay && <div className="sidebar-backdrop" onClick={collapseOverlay} aria-hidden="true" />}
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''} ${overlay ? 'overlay' : ''} ${screen !== 'desktop' ? 'rail' : ''}`}>
      <div className="brand">
        <img
          src={collapsed ? '/logo-icon.png' : '/logo-vertical.png'}
          alt="Vitrola Music"
          className="brand-logo"
        />
      </div>
      {/* No desktop o botão fica no canto; no tablet/celular, abaixo do logo (a barra é estreita). */}
      <button
        className="collapse-toggle"
        onClick={toggleSidebar}
        aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
        title={collapsed ? 'Expandir menu' : 'Recolher menu'}
        aria-expanded={!collapsed}
      >
        <Chevron direction={collapsed ? 'right' : 'left'} />
      </button>
      <nav>
        {MENU.map((item) => (
          <button
            key={item.kind}
            className={
              (item.kind === 'playlists' && inPlaylists) || view.kind === item.kind
                ? 'active'
                : ''
            }
            onClick={() => go({ kind: item.kind })}
            title={item.label}
          >
            <span className="menu-icon">{item.icon}</span>
            {!collapsed && <span className="menu-label">{item.label}</span>}
          </button>
        ))}
      </nav>
      <div className="sidebar-footer" style={{ marginTop: 'auto' }}>
        <button
          className={view.kind === 'analytics' ? 'active' : ''}
          onClick={() => go({ kind: 'analytics' })}
          title="Paranoic"
        >
          <span className="menu-icon">📊</span>
          {!collapsed && <span className="menu-label">Paranoic</span>}
        </button>
        <button
          onClick={() => {
            collapseOverlay();
            setSettingsOpen(true);
          }}
          title="Configurações"
        >
          <span className="menu-icon">⚙</span>
          {!collapsed && <span className="menu-label">Configurações</span>}
        </button>
        {BUY_ME_A_COFFEE_URL && (
          <a
            className="buy-me-a-coffee"
            href={BUY_ME_A_COFFEE_URL}
            target="_blank"
            rel="noopener noreferrer"
            title="Buy me a coffee"
          >
            <span className="menu-icon">☕</span>
            {!collapsed && <span className="menu-label">Buy me a coffee</span>}
          </a>
        )}
      </div>
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </aside>
    </>
  );
}

/** Distância mínima (px) do deslize horizontal para abrir/fechar o menu. */
const SWIPE_MIN = 50;
/** Área (px a partir da esquerda) onde o deslize para a direita pode começar: a barra de ícones e um pouco além. */
const SWIPE_EDGE = 96;
/** Elementos com arrasto horizontal próprio: não abrem o menu. */
const HORIZONTAL_SCROLLERS = '.filter-row, .search-filters, .album-carousel, input[type="range"], .progress, .car-progress-bar';

/**
 * Tablet/celular: deslizar o dedo para a direita a partir da barra de ícones abre o menu
 * com os nomes; com ele aberto, deslizar para a esquerda (em qualquer ponto) fecha.
 * Só conta gesto horizontal: rolar a página na vertical não abre o menu.
 */
function useSwipeToggle(enabled: boolean, expanded: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number } | null = null;

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return (start = null);
      // Modo carro ou modal na tela: o gesto é deles.
      if (document.querySelector('.car-player, .modal-overlay')) return (start = null);
      const t = e.touches[0];
      // Começou numa área que rola para o lado (filtros, carrossel, sliders): o arrasto é dela.
      if (!expanded && (e.target as Element | null)?.closest?.(HORIZONTAL_SCROLLERS)) return (start = null);
      // Fechado: só a partir da barra/borda esquerda (não briga com carrosséis e sliders da página).
      start = expanded || t.clientX <= SWIPE_EDGE ? { x: t.clientX, y: t.clientY } : null;
    };
    const onEnd = (e: TouchEvent) => {
      if (!start) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      start = null;
      if (Math.abs(dx) < SWIPE_MIN || Math.abs(dy) > Math.abs(dx) * 0.6) return;
      const { overlayExpanded, toggleSidebar } = useUi.getState();
      if (dx > 0 && !overlayExpanded) toggleSidebar();
      else if (dx < 0 && overlayExpanded) toggleSidebar();
    };
    const onCancel = () => (start = null);

    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchend', onEnd, { passive: true });
    document.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onCancel);
    };
  }, [enabled, expanded]);
}
