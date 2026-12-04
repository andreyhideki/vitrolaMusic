import { ChangeEvent, useRef, useState } from 'react';
import { api, errorMessage, send } from '../api';
import { plural } from '../format';
import { useNotice } from '../notice';
import { platform } from '../platform';

interface ImportResult {
  created: number;
  updated: number;
  unchanged: number;
  deleted: number;
  queued: number;
  skipped: number;
}

/** No navegador: baixa o arquivo pelo próprio navegador. */
function download(name: string, content: string, mimeType: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function summary(r: ImportResult): string {
  const parts: string[] = [];
  if (r.created) parts.push(`${plural(r.created, 'playlist nova', 'playlists novas')}`);
  if (r.updated) parts.push(`${plural(r.updated, 'atualizada', 'atualizadas')}`);
  if (r.deleted) parts.push(`${plural(r.deleted, 'excluída', 'excluídas')} (como no outro aparelho)`);
  if (!r.created && !r.updated && !r.deleted) parts.push('nenhuma playlist nova ou mais recente no arquivo');
  if (r.queued) parts.push(`${plural(r.queued, 'música', 'músicas')} na fila para baixar`);
  if (r.skipped) parts.push(`${plural(r.skipped, 'música', 'músicas')} sem identificação do catálogo (ignoradas)`);
  return `Playlists importadas: ${parts.join(', ')}.`;
}

/**
 * Configurações: levar as playlists para outro aparelho por um arquivo JSON. As músicas
 * não vão no arquivo: o aparelho que importa as baixa pela fila normal.
 */
export function PlaylistTransfer() {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [error, setError] = useState('');

  async function exportFile() {
    setBusy('export');
    setError('');
    try {
      const file = await api<{ playlists: unknown[] }>('/playlists/export');
      const name = `vitrola-playlists-${new Date().toISOString().slice(0, 10)}.json`;
      const content = JSON.stringify(file, null, 2);
      if (platform.saveFile) await platform.saveFile(name, content, 'application/json');
      else download(name, content, 'application/json');
      useNotice.getState().show(`${plural(file.playlists.length, 'playlist exportada', 'playlists exportadas')}.`, 'success');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function importFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // escolher o mesmo arquivo de novo também dispara
    if (!file) return;
    setBusy('import');
    setError('');
    try {
      let data: unknown;
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw new Error('O arquivo escolhido não é um arquivo de playlists do Vitrola.');
      }
      const r = await send<ImportResult>('POST', '/playlists/import', data);
      useNotice.getState().show(summary(r), 'success');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="form-group">
      <label>Playlists em arquivo</label>
      <p className="hint">
        Leve suas playlists para outro aparelho: exporte aqui e importe o arquivo no outro. As músicas não vão no
        arquivo: o outro aparelho baixa as que faltarem. Playlists que já existem lá só mudam se a do arquivo for
        mais recente; nenhuma é apagada.
      </p>
      <div className="actions">
        <button type="button" className="small" disabled={busy !== null} onClick={() => void exportFile()}>
          {busy === 'export' ? 'Exportando…' : 'Exportar playlists'}
        </button>
        <button type="button" className="small" disabled={busy !== null} onClick={() => input.current?.click()}>
          {busy === 'import' ? 'Importando…' : 'Importar playlists'}
        </button>
        <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => void importFile(e)} />
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
