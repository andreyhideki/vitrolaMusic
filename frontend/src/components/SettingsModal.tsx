import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, AppSettings, errorMessage, send } from '../api';
import { useAuth } from '../auth';
import { playerControls } from '../player/usePlayerAudio';
import { useNotice } from '../notice';
import { useCarMode } from '../carMode';
import { platform } from '../platform';
import { HOME_LIMIT_MAX, useHomePrefs } from '../homePrefs';
import { useStreaming } from '../streaming';
import { Switch } from './Switch';
import { ConfirmModal } from './ConfirmModal';
import { useLibrary } from '../library';
import { useNav } from '../nav';
import { plural } from '../format';
import { BackgroundDownloads } from './BackgroundDownloads';
import { PlaylistTransfer } from './PlaylistTransfer';
import { useBackHandler } from '../backButton';
import { APP_VERSION, AppVersion, fetchServerVersion, forceUpdate, formatVersion, sameVersion } from '../version';

interface Props {
  open: boolean;
  onClose: () => void;
}

const QUALITY_OPTIONS: { value: AppSettings['audioQuality']; label: string }[] = [
  { value: 'low', label: 'Baixa' },
  { value: 'medium', label: 'Média' },
  { value: 'high', label: 'Alta' },
];

/** Prazo máximo da limpeza automática (1 ano); o slider anda de 5 em 5 dias. */
const CLEANUP_MAX_DAYS = 365;

function cleanupLabel(days: number): string {
  if (days <= 0) return 'Não apagar';
  if (days >= CLEANUP_MAX_DAYS) return '1 ano';
  if (days < 30) return `${days} dias`;
  const months = Math.round(days / 30);
  return `${days} dias (~${months} ${months === 1 ? 'mês' : 'meses'})`;
}

export function SettingsModal({ open, onClose }: Props) {
  const homeLimit = useHomePrefs((s) => s.limit);
  const setHomeLimit = useHomePrefs((s) => s.setLimit);
  const carAuto = useCarMode((s) => s.auto);
  const setCarAuto = useCarMode((s) => s.setAuto);
  const carPermission = useCarMode((s) => s.permission);
  const authDisabled = useAuth((s) => s.disabled);
  const [settings, setSettings] = useState<AppSettings>({
    audioQuality: 'medium',
    mediaDir: '',
    streamWithoutDownload: false,
    cleanupUnusedAfterDays: 0,
    crossfadeSeconds: 0,
    normalizeVolume: true,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [wiping, setWiping] = useState(false);
  const folderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setError('');
    api<AppSettings>('/settings')
      .then(setSettings)
      .catch((e) => setError(errorMessage(e)));
  }, [open]);

  useBackHandler(open, onClose);

  if (!open) return null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const s = await send<AppSettings>('POST', '/settings', settings);
      setSettings(s);
      // Vale na hora: player (crossfade, volume) e botões ▶ das faixas não baixadas (streaming).
      playerControls.configure({ crossfadeSeconds: s.crossfadeSeconds, normalizeVolume: s.normalizeVolume });
      useStreaming.getState().setEnabled(s.streamWithoutDownload);
      // Salvou: fecha o modal e confirma com um aviso (em caso de erro ele fica aberto).
      useNotice.getState().show('Configurações salvas', 'success');
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  async function wipeLibrary() {
    setConfirmWipe(false);
    setWiping(true);
    setError('');
    try {
      const r = await send<{ playlists: number; tracks: number }>('POST', '/library/wipe', { confirm: true });
      playerControls.reset();
      useLibrary.getState().clear();
      useNav.getState().go({ kind: 'library' });
      useNotice.getState().show(
        `Apagado: ${plural(r.playlists, 'playlist', 'playlists')} e ${plural(r.tracks, 'música', 'músicas')}`,
        'success',
      );
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setWiping(false);
    }
  }

  function handleFolderSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const relative = files[0].webkitRelativePath;
    const folderName = relative.split('/')[0];
    if (folderName) {
      setSettings((prev) => ({ ...prev, mediaDir: folderName }));
    }
  }

  const modal = (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Configurações</h2>
        <form onSubmit={save}>
          <div className="form-group">
            <label>Qualidade do áudio baixado</label>
            <div className="option-group">
              {QUALITY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`option ${settings.audioQuality === opt.value ? 'active' : ''}`}
                  onClick={() => setSettings({ ...settings, audioQuality: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="form-group">
            <Switch
              checked={settings.streamWithoutDownload}
              onChange={(v) => setSettings({ ...settings, streamWithoutDownload: v })}
            >
              Tocar músicas que ainda não foram baixadas (streaming)
            </Switch>
            <p className="hint">
              Libera o ▶ das músicas importadas que ainda estão baixando ou falharam: elas tocam direto da
              internet, sem esperar o download. Usa mais dados móveis.
            </p>
          </div>

          <div className="form-group">
            <label htmlFor="home-limit">
              Itens por seção na tela Início: <strong>{homeLimit > 0 ? homeLimit : 'todos'}</strong>
            </label>
            <input
              id="home-limit"
              type="range"
              className="range"
              min={0}
              max={HOME_LIMIT_MAX}
              step={1}
              value={homeLimit}
              onChange={(e) => setHomeLimit(Number(e.target.value))}
            />
            <p className="hint">
              Quantas playlists, álbuns e músicas a visão "Tudo" da Início mostra (cada seção tem "Ver todos").
              Use 0 para mostrar tudo. Vale na hora e fica salvo neste aparelho.
            </p>
          </div>

          <div className="form-group">
            <label htmlFor="crossfade">
              Transição entre músicas (crossfade):{' '}
              <strong>{settings.crossfadeSeconds > 0 ? `${settings.crossfadeSeconds} s` : 'desligada'}</strong>
            </label>
            <input
              id="crossfade"
              type="range"
              className="range"
              min={0}
              max={12}
              step={1}
              value={settings.crossfadeSeconds}
              onChange={(e) => setSettings({ ...settings, crossfadeSeconds: Number(e.target.value) })}
            />
            <p className="hint">
              Nos últimos segundos da música, o volume vai diminuindo enquanto a próxima já começa a tocar.
              Use 0 para esperar a música terminar.
            </p>
          </div>

          <div className="form-group">
            <Switch
              checked={settings.normalizeVolume}
              onChange={(v) => setSettings({ ...settings, normalizeVolume: v })}
            >
              Equalizar o volume entre as músicas
            </Switch>
            <p className="hint">
              Ajusta o volume de cada música pela intensidade medida dela, para que todas toquem num nível
              parecido. Músicas muito altas ficam mais baixas, então talvez seja preciso subir o volume geral.
            </p>
          </div>

          {platform.car && (
            <div className="form-group">
              <Switch checked={carAuto} onChange={(v) => void setCarAuto(v)}>
                Abrir o modo carro ao conectar no Bluetooth do carro
              </Switch>
              <p className="hint">
                Mostra a capa em tela cheia e botões grandes quando o celular conecta no som do carro, e volta ao
                normal quando desconecta. Para reconhecer o carro, o Android pede a permissão "Dispositivos próximos".
                {carAuto && !carPermission && ' Permissão ainda não concedida: libere em Informações do app → Permissões.'}
                {' '}O botão 🚗 abre o modo carro a qualquer momento.
              </p>
            </div>
          )}

          <BackgroundDownloads />

          <div className="form-group">
            <label htmlFor="cleanup-days">
              Apagar músicas não tocadas após: <strong>{cleanupLabel(settings.cleanupUnusedAfterDays)}</strong>
            </label>
            <input
              id="cleanup-days"
              type="range"
              className="range"
              min={0}
              max={CLEANUP_MAX_DAYS}
              step={5}
              value={Math.min(CLEANUP_MAX_DAYS, settings.cleanupUnusedAfterDays)}
              onChange={(e) => setSettings({ ...settings, cleanupUnusedAfterDays: Number(e.target.value) })}
            />
            <p className="hint">
              Músicas baixadas que não forem tocadas nesse prazo são apagadas automaticamente para liberar espaço.
              Use 0 para nunca apagar.
            </p>
          </div>

          {/* No APK os arquivos ficam na pasta privada do app: não há o que escolher. */}
          {!platform.nativeApp && (
          <div className="form-group">
            <label>Pasta das músicas baixadas</label>
            <div className="folder-input">
              <input
                type="text"
                value={settings.mediaDir}
                onChange={(e) => setSettings({ ...settings, mediaDir: e.target.value })}
                placeholder="Padrão: media (dentro da pasta data/)"
              />
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
              >
                Selecionar pasta
              </button>
              <input
                ref={folderInputRef}
                type="file"
                {...{ webkitdirectory: 'true', directory: 'true' }}
                style={{ display: 'none' }}
                onChange={handleFolderSelect}
              />
            </div>
          </div>
          )}

          {/* Acesso pela rede e login só existem na versão de computador (no APK tudo roda no celular). */}
          {!platform.nativeApp && (
            <div className="form-group">
              <label>Acesso</label>
              <p className="hint">
                Para usar no celular, defina <code>VITROLA_BIND=0.0.0.0</code> no arquivo <code>.env</code> da
                raiz, rode <code>make up</code> e abra <code>http://IP-deste-computador:5173</code>. O token de
                acesso aparece com <code>make token</code>. No Android, permita <strong>Dispositivos próximos /
                Rede local</strong> nas permissões do navegador; sem isso aparece <code>ERR_TOO_MANY_RETRIES</code>.
              </p>
              {authDisabled ? (
                <p className="error">Login desativado (AUTH_DISABLED=true): qualquer pessoa na rede tem acesso. Use só para testes.</p>
              ) : (
                <button type="button" className="small danger" onClick={() => useAuth.getState().logout()}>
                  Sair deste aparelho
                </button>
              )}
            </div>
          )}

          <PlaylistTransfer />

          <div className="form-group">
            <label>Apagar biblioteca</label>
            <p className="hint">
              Apaga todas as playlists e todas as músicas do aparelho (inclusive as que ainda estão baixando) e
              libera o espaço. O histórico das estatísticas é mantido. Não dá para desfazer.
            </p>
            <button type="button" className="small danger" disabled={wiping} onClick={() => setConfirmWipe(true)}>
              {wiping ? 'Apagando…' : 'Apagar todas as playlists e músicas'}
            </button>
          </div>

          <VersionInfo open={open} />

          {error && <p className="error">{error}</p>}

          <div className="modal-actions">
            <button type="button" onClick={onClose}>Fechar</button>
            <button type="submit" className="primary" disabled={loading}>
              {loading ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return createPortal(
    <>
      {modal}
      <ConfirmModal
        open={confirmWipe}
        title="Apagar todas as playlists e músicas"
        message="Todas as playlists, álbuns e músicas baixadas serão apagados deste aparelho. Esta ação não pode ser desfeita. Continuar?"
        confirmText="Apagar tudo"
        onConfirm={wipeLibrary}
        onCancel={() => setConfirmWipe(false)}
      />
    </>,
    document.body,
  );
}

/** Versão em execução e, no navegador, comparação com a do servidor + "Forçar atualização". */
function VersionInfo({ open }: { open: boolean }) {
  const [server, setServer] = useState<AppVersion | null>(null);
  const [checkError, setCheckError] = useState(false);
  const [updating, setUpdating] = useState(false);
  const native = !!platform.nativeApp;

  async function check() {
    setCheckError(false);
    setServer(null);
    try {
      setServer(await fetchServerVersion());
    } catch {
      setCheckError(true);
    }
  }

  useEffect(() => {
    if (open && !native) void check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const outdated = server !== null && !sameVersion(APP_VERSION, server);

  return (
    <div className="form-group">
      <label>Versão</label>
      <p className="hint">
        Em uso: <code>{formatVersion(APP_VERSION)}</code>
        {server && outdated && (
          <>
            <br />
            No servidor: <code>{formatVersion(server)}</code>
          </>
        )}
      </p>
      {native ? (
        <p className="hint">No app Android, atualize instalando o APK novo.</p>
      ) : (
        <>
          {server === null && !checkError && <p className="hint">Verificando…</p>}
          {checkError && <p className="error">Não foi possível consultar a versão do servidor.</p>}
          {server && (outdated ? (
            <p className="error">Desatualizada: há uma versão mais nova no servidor.</p>
          ) : (
            <p className="hint version-ok">Atualizada.</p>
          ))}
          <div className="actions">
            <button type="button" className="small" onClick={() => void check()}>
              Verificar de novo
            </button>
            <button
              type="button"
              className={`small ${outdated ? 'primary' : ''}`}
              disabled={updating}
              onClick={() => {
                setUpdating(true);
                void forceUpdate();
              }}
            >
              {updating ? 'Atualizando…' : 'Forçar atualização'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
