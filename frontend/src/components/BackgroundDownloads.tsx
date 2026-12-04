import { useEffect, useState } from 'react';
import { platform } from '../platform';

/**
 * Configurações (só no APK): mostra se o Android limita o app em segundo plano
 * (otimização de bateria) e oferece liberar. Limitado, os downloads quase param ao
 * trocar de app.
 */
export function BackgroundDownloads() {
  const background = platform.background;
  const [unrestricted, setUnrestricted] = useState<boolean | null>(null);

  useEffect(() => {
    if (!background) return;
    const check = () => {
      background.isUnrestricted().then(setUnrestricted, () => setUnrestricted(null));
    };
    check();
    // Volta do diálogo/tela do sistema: confere de novo. No APK o WebView pode seguir
    // "visível" em segundo plano (downloads), então o foco da janela também conta.
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
    };
  }, [background]);

  if (!background) return null;

  return (
    <div className="form-group">
      <label>Downloads em segundo plano</label>
      {unrestricted === true ? (
        <p className="hint">
          Liberado: o Android não limita o app em segundo plano. Em celulares Xiaomi/Redmi, confira também em
          Informações do app → Economia de bateria → <strong>Sem restrições</strong>.
        </p>
      ) : unrestricted === false && (
        <p className="hint">
          O Android está limitando o app em segundo plano: ao usar outro app ou apagar a tela, os downloads ficam
          lentos ou param. Libere para continuarem no ritmo normal.
        </p>
      )}
      <div className="actions">
        {unrestricted === false && (
          <button type="button" className="small primary" onClick={() => void background.requestUnrestricted()}>
            Liberar
          </button>
        )}
        <button type="button" className="small" onClick={() => void background.openAppSettings()}>
          Abrir informações do app
        </button>
      </div>
    </div>
  );
}
