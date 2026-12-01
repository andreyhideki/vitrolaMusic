import { useEffect, useState } from 'react';

/** Quanto a área visível precisa encolher (px) para contar como teclado aberto. A barra de endereço do Chrome muda ~56px. */
const KEYBOARD_MIN_PX = 150;

const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);

/** Campo que abre o teclado virtual ao receber foco. */
function isTextField(el: Element | null): boolean {
  if (el instanceof HTMLInputElement) return !el.readOnly && !NON_TEXT_INPUTS.has(el.type);
  if (el instanceof HTMLTextAreaElement) return !el.readOnly;
  return el instanceof HTMLElement && el.isContentEditable;
}

function visibleHeight(): number {
  return window.visualViewport?.height ?? window.innerHeight;
}

function orientation(): string {
  return screen.orientation?.type ?? (window.innerWidth > window.innerHeight ? 'landscape' : 'portrait');
}

/**
 * Teclado virtual aberto: há um campo de texto focado **e** a área visível encolheu mais de
 * `KEYBOARD_MIN_PX` em relação à altura de referência (a maior altura vista sem campo focado).
 * Vale no APK (o WebView é redimensionado) e no navegador (só o viewport visual encolhe).
 * Os dois sinais juntos cobrem o "voltar" do Android, que fecha o teclado sem tirar o foco.
 * Com `enabled` falso (desktop sem tela de toque), sempre `false`.
 */
export function useKeyboardOpen(enabled: boolean): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setOpen(false);
      return;
    }
    let base = visibleHeight();
    let lastOrientation = orientation();
    let frame = 0;

    const update = () => {
      const focused = isTextField(document.activeElement);
      const height = visibleHeight();
      const current = orientation();
      if (current !== lastOrientation) {
        // Girou a tela: recomeça a referência (na dúvida, o player aparece).
        lastOrientation = current;
        base = height;
      } else if (!focused || height > base) {
        base = height;
      }
      setOpen(focused && base - height > KEYBOARD_MIN_PX);
    };
    // No focusout o próximo campo ainda não recebeu o foco: espera um frame.
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };

    const vv = window.visualViewport;
    document.addEventListener('focusin', schedule);
    document.addEventListener('focusout', schedule);
    vv?.addEventListener('resize', schedule);
    window.addEventListener('resize', schedule);
    update();
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('focusin', schedule);
      document.removeEventListener('focusout', schedule);
      vv?.removeEventListener('resize', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [enabled]);

  return open;
}
