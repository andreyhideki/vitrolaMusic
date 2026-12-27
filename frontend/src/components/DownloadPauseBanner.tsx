import { useState } from 'react';
import { errorMessage } from '../api';
import { pauseMessage, resumeDownloadsNow, useDownloadPause } from '../downloadPause';
import { useNotice } from '../notice';

/** Aviso fixo no topo enquanto o YouTube limita a rede e os downloads esperam. */
export function DownloadPauseBanner() {
  const { pausedUntil, waiting } = useDownloadPause();
  const [busy, setBusy] = useState(false);

  if (!pausedUntil) return null;

  const retry = async () => {
    setBusy(true);
    try {
      await resumeDownloadsNow();
    } catch (e) {
      useNotice.getState().show(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pause-banner" role="status">
      <span>{pauseMessage(pausedUntil, waiting)}</span>
      <button onClick={retry} disabled={busy} title="Útil se você trocou de rede (ex.: do Wi-Fi para os dados móveis)">
        Tentar agora
      </button>
    </div>
  );
}
