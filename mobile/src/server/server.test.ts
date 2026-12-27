/**
 * Roda a API de `api/src` pelos adaptadores do APK (mesmos aliases do build), com o
 * Filesystem do Capacitor e o plugin nativo simulados em memória.
 */
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const files = new Map<string, string>();
const dirs = new Set<string>();
const pathOf = (uri: string) => decodeURIComponent(uri.replace(/^file:\/\//, ''));
const missing = () => Promise.reject(new Error('File does not exist'));

vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA', External: 'EXTERNAL' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {
    getUri: async ({ directory, path }: { directory: string; path: string }) => ({
      uri: `file:///app/${directory === 'DATA' ? 'files' : 'external'}/${path}`,
    }),
    mkdir: async ({ path }: { path: string }) => void dirs.add(pathOf(path)),
    stat: async ({ path }: { path: string }) => {
      const p = pathOf(path);
      if (files.has(p)) return { type: 'file', size: files.get(p)!.length, mtime: 0 };
      if (dirs.has(p)) return { type: 'directory', size: 0, mtime: 0 };
      return missing();
    },
    readFile: async ({ path }: { path: string }) => (files.has(pathOf(path)) ? { data: files.get(pathOf(path))! } : missing()),
    writeFile: async ({ path, data }: { path: string; data: string }) => void files.set(pathOf(path), data),
    deleteFile: async ({ path }: { path: string }) => (files.delete(pathOf(path)) ? undefined : missing()),
    rename: async ({ from, to }: { from: string; to: string }) => {
      files.set(pathOf(to), files.get(pathOf(from))!);
      files.delete(pathOf(from));
    },
    copy: async ({ from, to }: { from: string; to: string }) => void files.set(pathOf(to), files.get(pathOf(from))!),
    readdir: async ({ path }: { path: string }) => {
      const dir = pathOf(path).replace(/\/$/, '');
      if (!dirs.has(dir)) return missing();
      const list = [...files.keys()].filter((f) => f.startsWith(dir + '/') && !f.slice(dir.length + 1).includes('/'));
      return { files: list.map((f) => ({ name: f.slice(dir.length + 1), type: 'file', size: files.get(f)!.length })) };
    },
  },
}));

/** Quando definido, o download do yt-dlp espera esta promessa (simula um download em andamento). */
let holdDownload: Promise<void> | null = null;

/** Quantos downloads seguidos ainda vão falhar com o 403 do YouTube. */
let failDownloads = 0;
let downloadError = 'ERROR: unable to download video data: HTTP Error 403: Forbidden';
/** Linha de progresso emitida ao começar o download (faixa que toca enquanto baixa). */
let partialLine = '';
/** Vídeo que a busca simulada encontra. */
const VIDEO_ID = 'abc-DEF_123';
let emitOutput: (e: { id: string; line: string }) => void = () => {};

const exec = vi.fn(async ({ id, cmd, args }: { id: string; cmd: string; args: string[] }) => {
  if (cmd === 'yt-dlp' && args[0] === '--version') return { exitCode: 0, stdout: '2026.10.26', stderr: '' };
  if (cmd === 'yt-dlp' && args.includes('-g')) return { exitCode: 0, stdout: 'https://stream.example/audio\n', stderr: '' };
  if (cmd === 'yt-dlp') {
    emitOutput({ id, line: `[youtube] ${VIDEO_ID}: Downloading webpage` });
    if (failDownloads > 0) {
      failDownloads--;
      return { exitCode: 1, stdout: '', stderr: downloadError };
    }
    if (partialLine) emitOutput({ id, line: partialLine });
    if (holdDownload) await holdDownload;
    files.set(args[args.indexOf('-o') + 1], 'mp3-bytes');
    return { exitCode: 0, stdout: '', stderr: '' };
  }
  if (cmd === 'ffprobe') return { exitCode: 0, stdout: '192000\n', stderr: '' };
  return { exitCode: 0, stdout: '', stderr: '[Parsed_ebur128_0] Summary:\n\n  Integrated loudness:\n    I:          -9.5 LUFS\n    Threshold: -19.6 LUFS\n' };
});

vi.mock('../native', () => ({
  Vitrola: { exec, kill: vi.fn(), setKeepAlive: vi.fn(), addListener: vi.fn(async (_event: string, fn: typeof emitOutput) => {
    emitOutput = fn;
    return { remove: vi.fn() };
  }) },
}));

// No Node o sql.js acha o WASM sozinho (ao lado do .js); o `locateFile` do app é para o WebView.
vi.mock('sql.js', async () => {
  const real = createRequire(import.meta.url)('sql.js') as (opts?: object) => Promise<unknown>;
  return { default: () => real() };
});

const catalogAlbum = {
  id: 10,
  title: 'Disco',
  release_date: '1999-01-01',
  cover_big: 'https://img/c.jpg',
  artist: { id: 7, name: 'Banda', picture_medium: null },
  genres: { data: [{ name: 'Rock' }] },
  tracks: { data: [{ id: 101, title: 'Faixa #1', duration: 200, track_position: 1, artist: { name: 'Banda' } }] },
};

const catalogPlaylistTracks = [
  { id: 201, title: 'Hit', duration: 180, artist: { id: 8, name: 'Outra' }, album: { id: 20, title: 'Outro', cover_medium: 'https://img/o.jpg' } },
  { id: 201, title: 'Hit', duration: 180, artist: { id: 8, name: 'Outra' }, album: { id: 20, title: 'Outro', cover_medium: 'https://img/o.jpg' } },
];

let server: typeof import('./index');
/** Quantas vezes o catálogo externo foi consultado para o álbum 10. */
let albumCatalogCalls = 0;
let call: (path: string, init?: { method?: string; body?: unknown }) => Promise<{ status: number; body: any }>;

beforeAll(async () => {
  const { bootstrap } = await import('../bootstrap');
  await bootstrap();
  server = await import('./index');
  // Sem intervalo entre as músicas; o teste do espaçamento define o dele.
  const { pacing } = await import('../../../api/src/services/downloader');
  Object.assign(pacing, { minMs: 0, maxMs: 0 });

  // fetch externo (catálogo): simulado. /api/*: vai para os routers locais.
  const external = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/album/10')) {
      albumCatalogCalls++;
      return new Response(JSON.stringify(catalogAlbum));
    }
    if (url.includes('/playlist/55/tracks')) {
      return new Response(JSON.stringify({ data: url.includes('index=0') ? catalogPlaylistTracks : [] }));
    }
    if (url.includes('/playlist/55')) return new Response(JSON.stringify({ id: 55, title: 'Rock 80', description: '', creator: { name: 'Editor' } }));
    if (url.includes('/album/20')) {
      albumCatalogCalls++;
      return new Response(JSON.stringify({ ...catalogAlbum, id: 20, title: 'Outro', genres: { data: [{ name: 'Pop' }] }, tracks: { data: [{ id: 201, title: 'Hit', duration: 180, track_position: 4 }] } }));
    }
    if (url.includes('/search/')) return new Response(JSON.stringify({ data: [] }));
    return new Response('{}', { status: 404 });
  });
  (globalThis as any).window = { fetch: external };
  (globalThis as any).location = { origin: 'https://localhost' };
  globalThis.fetch = external as typeof fetch;
  server.installLocalFetch();

  call = async (path, init) => {
    const res = await (globalThis as any).window.fetch(path, {
      method: init?.method ?? 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
});

// Atenção: os testes abaixo compartilham o mesmo banco e dependem da ordem (cada um usa o que o
// anterior importou; o último apaga tudo). Ao inserir um teste novo, confira os que vêm depois.
describe('API local do APK', () => {
  it('responde auth desligada, como AUTH_DISABLED', async () => {
    expect(await call('/api/auth/status')).toEqual({ status: 200, body: { authenticated: true, disabled: true } });
  });

  it('cria, lista e exclui playlists (repo.ts + better-sqlite3 sobre sql.js)', async () => {
    const created = await call('/api/playlists', { method: 'POST', body: { name: 'Favoritas' } });
    expect(created.status).toBe(201);
    expect(created.body.name).toBe('Favoritas');

    const list = await call('/api/playlists');
    expect(list.body.map((p: any) => p.name)).toEqual(['Favoritas']);

    const del = await call(`/api/playlists/${created.body.id}`, { method: 'DELETE' });
    expect(del.status).toBe(204);
    expect((await call(`/api/playlists/${created.body.id}`)).status).toBe(404);
  });

  it('valida entrada com HttpError, como o middleware da API', async () => {
    expect(await call('/api/playlists', { method: 'POST', body: {} })).toEqual({
      status: 400,
      body: { error: 'Campo "name" é obrigatório' },
    });
    expect((await call('/api/nao-existe')).body).toEqual({ error: 'Rota não encontrada' });
  });

  it('salva configurações e ignora cookies (opção removida)', async () => {
    const saved = await call('/api/settings', { method: 'POST', body: { crossfadeSeconds: 5, youtubeCookiesContent: 'cookie' } });
    expect(saved.body.crossfadeSeconds).toBe(5);
    expect(saved.body).not.toHaveProperty('youtubeCookiesPath');
    expect(files.has('/app/files/vitrola/youtube-cookies.txt')).toBe(false);
  });

  it('importa um álbum, baixa pelo yt-dlp nativo e mede bitrate/loudness', async () => {
    const imported = await call('/api/import/album', { method: 'POST', body: { catalogId: '10' } });
    expect(imported.status).toBe(201);

    await vi.waitFor(async () => {
      const lib = await call('/api/library');
      expect(lib.body.tracks).toHaveLength(1);
    }, { timeout: 5000 });

    const track = (await call('/api/library')).body.tracks[0];
    expect(track).toMatchObject({ title: 'Faixa #1', downloadStatus: 'ready', bitrateKbps: 192, loudnessLufs: -9.5, genreName: 'Rock' });
    expect(files.has('/app/files/vitrola/media/Banda - Disco - Faixa #1.mp3')).toBe(true);

    const progress = await call(`/api/tracks/${track.id}/progress`);
    expect(progress.body).toEqual({ percent: 100, status: 'ready' });

    const usage = await call('/api/library/usage');
    expect(usage.body).toEqual({ bytes: 'mp3-bytes'.length, trackCount: 1 });

    // Arquivo local: URL do WebView com o nome codificado (o "#" não pode virar fragmento).
    const src = await server.resolveStreamUrl(String(track.id), `/api/tracks/${track.id}/stream`);
    expect(src).toContain('Faixa%20%231.mp3');
    // Pedida como streaming, mas já baixada: toca o arquivo.
    expect(await server.resolveStreamUrl(String(track.id), `/api/tracks/${track.id}/stream-url`)).toBe(src);
  });

  it('toca durante o download: insiste após o 403 e devolve o arquivo parcial', async () => {
    const { db } = await import('../../../api/src/db');
    const { releasePartial } = await import('../../../api/src/services/external');
    const track = (await call('/api/library')).body.tracks[0];
    db.prepare("UPDATE tracks SET download_status = 'failed', attempts = 3 WHERE id = ?").run(track.id);

    let finish = () => {};
    holdDownload = new Promise((resolve) => (finish = resolve));
    failDownloads = 2;
    const original = `/app/files/vitrola/media/tmp-download-${track.id}.webm`;
    partialLine = `[download]  10.0%|100000|1000000|${original}`;

    const url = await server.resolveStreamUrl(String(track.id), `/api/tracks/${track.id}/stream-url`);
    expect(url).toBe(`https://localhost/_vitrola_media_${original}?total=1000000`);
    expect(failDownloads).toBe(0);
    expect(exec.mock.lastCall![0].args).toContain('youtube:player_client=visionos'); // busca rápida
    expect((await call(`/api/tracks/${track.id}`)).body.downloadStatus).toBe('downloading');

    // Terminou: o MP3 fica pronto, e o original só some quando o player larga a faixa.
    files.set(original, 'webm');
    finish();
    holdDownload = null;
    partialLine = '';
    await vi.waitFor(async () => expect((await call(`/api/tracks/${track.id}`)).body.downloadStatus).toBe('ready'));
    expect(files.has(original)).toBe(true);
    await releasePartial(track.id);
    expect(files.has(original)).toBe(false);
  });

  it('pausa a fila quando o YouTube bloqueia a rede e volta com uma música só', async () => {
    const { db } = await import('../../../api/src/db');
    const { enqueueDownload } = await import('../../../api/src/services/downloader');
    const track = (await call('/api/library')).body.tracks[0];
    db.prepare("UPDATE tracks SET download_status = 'failed' WHERE id = ?").run(track.id);
    const usual = downloadError;
    downloadError = 'ERROR: [youtube] abc: Sign in to confirm you’re not a bot.';
    failDownloads = 10;
    await expect(server.resolveStreamUrl(String(track.id), `/api/tracks/${track.id}/stream-url`)).rejects.toThrow('O YouTube limitou');
    expect(failDownloads).toBe(9); // um pedido só
    const minutesLeft = async () => Math.round(((await call('/api/downloads/status')).body.pausedUntil - Date.now()) / 60_000);
    expect(await minutesLeft()).toBe(15);

    // Durante a pausa: tudo fica "Na fila", sem nenhum pedido novo, e o serviço do Android pode parar.
    const { albumId, artistId } = track;
    const add = db.prepare("INSERT INTO tracks (ext_id, title, album_id, artist_id, download_status) VALUES (?, ?, ?, ?, 'failed')");
    const others = [1, 2, 3].map((n) => Number(add.run(`pausa:${n}`, `Pausa ${n}`, albumId, artistId).lastInsertRowid));
    const count = (status: string) => (db.prepare('SELECT COUNT(*) AS c FROM tracks WHERE download_status = ?').get(status) as { c: number }).c;
    await call('/api/tracks/retry', { method: 'POST', body: { trackIds: others } });
    await vi.waitFor(async () => expect((await call('/api/downloads/status')).body.waiting).toBe(4));
    expect(count('pending')).toBe(4);
    expect(failDownloads).toBe(9);
    expect(server.pendingDownloads()).toBe(0);
    expect((await call(`/api/tracks/${track.id}/stream-url`)).status).toBe(503);

    // A pasta de importação não depende do YouTube.
    files.set('/app/external/import/Banda - Pausa 3.mp3', 'local');
    dirs.add('/app/external/import');
    enqueueDownload(others[2]);
    await vi.waitFor(() => expect(count('ready')).toBe(1));
    files.delete('/app/external/import/Banda - Pausa 3.mp3');
    expect(await minutesLeft()).toBe(15);

    // Fim da pausa com a rede ainda bloqueada: uma música testa e a pausa aumenta.
    await call('/api/downloads/resume', { method: 'POST' });
    await vi.waitFor(async () => expect(await minutesLeft()).toBe(30));
    expect(failDownloads).toBe(8);

    // Rede liberada: uma de cada vez até a primeira dar certo, depois a fila toda.
    failDownloads = 0;
    downloadError = usual;
    let finish = () => {};
    holdDownload = new Promise((resolve) => (finish = resolve));
    db.prepare("UPDATE settings SET value = '1' WHERE key = 'downloadPausedUntil'").run(); // venceu o horário
    await call('/api/downloads/status');
    expect(count('downloading')).toBe(1);
    expect(count('pending')).toBe(2);
    finish();
    holdDownload = null;
    await vi.waitFor(() => expect(count('ready')).toBe(4));
    expect((await call('/api/downloads/status')).body).toEqual({ pausedUntil: null, waiting: 0 });
    for (const id of others) await call(`/api/tracks/${id}`, { method: 'DELETE' });
  });

  it('a pausa cresce até 12 h enquanto a rede segue limitada e recomeça depois de um download', async () => {
    const { db } = await import('../../../api/src/db');
    const pause = await import('../../../api/src/services/downloadPause');
    const minutes = () => Math.round((pause.pausedUntil()! - Date.now()) / 60_000);
    const seen: number[] = [];
    for (let i = 0; i < 7; i++) {
      pause.pauseDownloads();
      seen.push(minutes());
      pause.endPause();
    }
    expect(seen).toEqual([15, 30, 60, 180, 360, 720, 720]);

    pause.downloadSucceeded();
    expect(pause.isProbing()).toBe(false);
    pause.pauseDownloads();
    expect(minutes()).toBe(15);

    // Relógio do aparelho atrasado em 3 h: a pausa de 15 min não vira uma de 3 h.
    db.prepare("UPDATE settings SET value = ? WHERE key = 'downloadPausedUntil'").run(String(Date.now() + 3 * 3_600_000));
    expect(pause.pausedUntil()).toBeNull();
    pause.endPause();
    pause.downloadSucceeded();
  });

  it('a música pedida e a próxima baixam mesmo com a fila normal ocupada', async () => {
    const { db } = await import('../../../api/src/db');
    const { enqueueDownload, downloadNow } = await import('../../../api/src/services/downloader');
    const { albumId, artistId } = (await call('/api/library')).body.tracks[0];
    const add = db.prepare("INSERT INTO tracks (ext_id, title, album_id, artist_id, download_status) VALUES (?, ?, ?, ?, 'pending')");
    const ids = [1, 2, 3, 4, 5].map((n) => Number(add.run(`teste:${n}`, `Fila ${n}`, albumId, artistId).lastInsertRowid));
    const downloading = () => db.prepare("SELECT id FROM tracks WHERE download_status = 'downloading' ORDER BY id").all().map((r: any) => r.id);

    let finish = () => {};
    holdDownload = new Promise((resolve) => (finish = resolve));
    ids.forEach(enqueueDownload);
    expect(downloading()).toEqual(ids.slice(0, 2));
    downloadNow(ids[3]);
    downloadNow(ids[4]);
    expect(downloading()).toEqual([ids[0], ids[1], ids[3], ids[4]]);

    finish();
    holdDownload = null;
    await vi.waitFor(() => expect(db.prepare("SELECT COUNT(*) AS c FROM tracks WHERE download_status <> 'ready'").get()).toEqual({ c: 0 }));
    for (const id of ids) await call(`/api/tracks/${id}`, { method: 'DELETE' });
  });

  it('novas tentativas usam o vídeo já encontrado; se ele sumiu, busca de novo', async () => {
    const { db } = await import('../../../api/src/db');
    const track = (await call('/api/library')).body.tracks[0];
    const videoId = () => (db.prepare('SELECT source_video_id AS v FROM tracks WHERE id = ?').get(track.id) as { v: string | null }).v;
    const queries = (from: number) =>
      exec.mock.calls.slice(from).map(([a]) => a).filter((a) => a.cmd === 'yt-dlp' && a.args[0] !== '--version').map((a) => a.args.at(-1));
    const play = () => server.resolveStreamUrl(String(track.id), `/api/tracks/${track.id}/stream-url`);
    const usual = downloadError;
    const direct = `https://www.youtube.com/watch?v=${VIDEO_ID}`;
    db.prepare("UPDATE tracks SET download_status = 'failed', source_video_id = NULL WHERE id = ?").run(track.id);

    let from = exec.mock.calls.length;
    failDownloads = 1; // 403: o vídeo continua valendo
    await play();
    expect(queries(from)).toEqual([expect.stringMatching(/^ytsearch1:/), direct]);
    expect(videoId()).toBe(VIDEO_ID);

    db.prepare("UPDATE tracks SET download_status = 'failed' WHERE id = ?").run(track.id);
    from = exec.mock.calls.length;
    downloadError = 'ERROR: [youtube] abc-DEF_123: Video unavailable';
    failDownloads = 1;
    await play();
    downloadError = usual;
    expect(queries(from)).toEqual([direct, expect.stringMatching(/^ytsearch1:/)]);
  });

  it('fila grande baixa uma música por vez, com intervalo; a pedida pelo player não espera', async () => {
    const { db } = await import('../../../api/src/db');
    const { enqueueDownload, downloadNow, pacing } = await import('../../../api/src/services/downloader');
    const { albumId, artistId } = (await call('/api/library')).body.tracks[0];
    const add = db.prepare("INSERT INTO tracks (ext_id, title, album_id, artist_id, download_status) VALUES (?, ?, ?, ?, 'pending')");
    const ids = [1, 2, 3, 4, 5, 6].map((n) => Number(add.run(`ritmo:${n}`, `Ritmo ${n}`, albumId, artistId).lastInsertRowid));
    const ready = () => (db.prepare("SELECT COUNT(*) AS c FROM tracks WHERE ext_id LIKE 'ritmo:%' AND download_status = 'ready'").get() as { c: number }).c;

    Object.assign(pacing, { minMs: 300, maxMs: 400 });
    try {
      ids.forEach(enqueueDownload);
      await vi.waitFor(() => expect(ready()).toBeGreaterThanOrEqual(3));
      await new Promise((r) => setTimeout(r, 100));
      const before = ready();
      expect(before).toBeLessThan(5); // as outras esperam o intervalo
      downloadNow(ids[5]);
      await vi.waitFor(() => expect(ready()).toBe(before + 1), { timeout: 150, interval: 10 });
      await vi.waitFor(() => expect(ready()).toBe(6), { timeout: 3000 });
    } finally {
      Object.assign(pacing, { minMs: 0, maxMs: 0 });
    }
    for (const id of ids) await call(`/api/tracks/${id}`, { method: 'DELETE' });
  });

  it('abre o álbum pela cópia do catálogo salva na importação, sem esperar a rede', async () => {
    const albumId = (await call('/api/library')).body.tracks[0].albumId;
    const before = albumCatalogCalls;
    const album = await call(`/api/albums/${albumId}`);
    expect(album.status).toBe(200);
    expect(album.body.tracks).toMatchObject([{ title: 'Faixa #1', downloadStatus: 'ready' }]);
    expect(albumCatalogCalls).toBe(before); // cópia recente: nada de rede

    // Álbum importado antes da cópia existir: responde com as faixas locais e busca em segundo plano.
    const { db } = await import('../../../api/src/db');
    db.prepare('DELETE FROM album_catalog WHERE album_id = ?').run(albumId);
    const legacy = await call(`/api/albums/${albumId}`);
    expect(legacy.body.tracks).toHaveLength(1);
    await vi.waitFor(() => expect(db.prepare('SELECT COUNT(*) AS n FROM album_catalog WHERE album_id = ?').get(albumId)).toEqual({ n: 1 }));
    expect(albumCatalogCalls).toBe(before + 1);
  });

  it('busca local separada do catálogo (scope)', async () => {
    const local = await call('/api/search?q=Faixa&scope=local');
    expect(local.body.local.tracks).toMatchObject([{ title: 'Faixa #1' }]);
    expect(local.body.external).toEqual({ tracks: [], albums: [], artists: [], playlists: [] });
    expect(local.body.warning).toBeUndefined();

    const external = await call('/api/search?q=Faixa&scope=external');
    expect(external.body.local.tracks).toEqual([]);
    expect(external.body.warning).toBeUndefined();
  });

  it('importa playlist do catálogo sem duplicar e completa o álbum em segundo plano', async () => {
    const preview = await call('/api/preview/playlist?catalogId=55');
    expect(preview.body.album).toMatchObject({ title: 'Rock 80', artistName: 'Editor' });
    expect(preview.body.tracks).toHaveLength(2);
    expect(preview.body.localId).toBeNull();

    const first = await call('/api/import/playlist', { method: 'POST', body: { catalogId: '55' } });
    expect(first.status).toBe(201);
    const again = await call('/api/import/playlist', { method: 'POST', body: { catalogId: '55' } });
    expect(again.body.playlistId).toBe(first.body.playlistId);
    // A prévia passa a saber que a playlist já foi importada ("Abrir playlist" em vez de "Importar").
    expect((await call('/api/preview/playlist?catalogId=55')).body.localId).toBe(first.body.playlistId);

    const playlist = await call(`/api/playlists/${first.body.playlistId}`);
    expect(playlist.body.name).toBe('Rock 80');
    expect(playlist.body.entries.map((e: any) => e.track.title)).toEqual(['Hit']);

    // Gênero e número da faixa vêm do álbum, buscado depois.
    await vi.waitFor(async () => {
      const t = (await call(`/api/playlists/${first.body.playlistId}`)).body.entries[0].track;
      expect(t).toMatchObject({ genreName: 'Pop', trackNumber: 4 });
    });
  });

  it('tenta baixar de novo as faixas com falha ou sem arquivo (POST /api/tracks/retry)', async () => {
    const { db } = await import('../../../api/src/db');
    const tracks = (await call('/api/library')).body.tracks as any[];
    const faixa = tracks.find((t) => t.title === 'Faixa #1');
    const hit = tracks.find((t) => t.title === 'Hit');
    await vi.waitFor(async () => expect((await call(`/api/tracks/${hit.id}`)).body.downloadStatus).toBe('ready'));

    // Falha depois das 3 tentativas: o retry zera as tentativas, limpa o erro e baixa de novo.
    db.prepare("UPDATE tracks SET download_status = 'failed', attempts = 3, error = 'sem rede' WHERE id = ?").run(hit.id);
    const retried = await call('/api/tracks/retry', { method: 'POST', body: { trackIds: [hit.id, faixa.id] } });
    expect(retried.status).toBe(202);
    // "Faixa #1" está pronta e com o arquivo no disco: fica de fora.
    expect(retried.body.tracks.map((t: any) => t.id)).toEqual([hit.id]);
    expect(retried.body.tracks[0]).toMatchObject({ error: null });
    await vi.waitFor(async () => expect((await call(`/api/tracks/${hit.id}`)).body).toMatchObject({ downloadStatus: 'ready', error: null }));
    expect(db.prepare('SELECT attempts FROM tracks WHERE id = ?').get(hit.id)).toEqual({ attempts: 1 });

    // "Pronta" mas o arquivo sumiu: volta para a fila e o arquivo é baixado de novo.
    const file = '/app/files/vitrola/media/Banda - Disco - Faixa #1.mp3';
    files.delete(file);
    const missingFile = await call('/api/tracks/retry', { method: 'POST', body: { trackIds: [faixa.id] } });
    expect(missingFile.body.tracks.map((t: any) => t.id)).toEqual([faixa.id]);
    await vi.waitFor(() => expect(files.has(file)).toBe(true));
    await vi.waitFor(async () => expect((await call(`/api/tracks/${faixa.id}`)).body.downloadStatus).toBe('ready'));

    expect((await call('/api/tracks/retry', { method: 'POST', body: { trackIds: [] } })).status).toBe(400);
  });

  it('retry ignora faixa pending (já na fila ou com backoff armado) e id inexistente', async () => {
    const { db } = await import('../../../api/src/db');
    const hit = ((await call('/api/library')).body.tracks as any[]).find((t) => t.title === 'Hit');
    // 'pending' sem estar em `scheduled`: o retry não pode abrir uma segunda cadeia de tentativas.
    db.prepare("UPDATE tracks SET download_status = 'pending', attempts = 2, error = 'x' WHERE id = ?").run(hit.id);
    const callsBefore = exec.mock.calls.length;
    const res = await call('/api/tracks/retry', { method: 'POST', body: { trackIds: [hit.id, 987654] } });
    expect(res.status).toBe(202);
    expect(res.body.tracks).toEqual([]);
    expect(db.prepare('SELECT download_status, attempts, error FROM tracks WHERE id = ?').get(hit.id)).toEqual({ download_status: 'pending', attempts: 2, error: 'x' });
    await new Promise((r) => setTimeout(r, 100));
    expect(exec.mock.calls.length).toBe(callsBefore); // nada foi enfileirado
    // volta ao normal para os testes seguintes
    db.prepare("UPDATE tracks SET download_status = 'ready', attempts = 1, error = NULL WHERE id = ?").run(hit.id);
  });

  it('retry de várias faixas com falha zera tentativas e baixa todas', async () => {
    const { db } = await import('../../../api/src/db');
    const tracks = (await call('/api/library')).body.tracks as any[];
    const ids = tracks.map((t) => t.id);
    db.prepare(`UPDATE tracks SET download_status = 'failed', attempts = 3, error = 'sem rede' WHERE id IN (${ids.join(',')})`).run();
    const res = await call('/api/tracks/retry', { method: 'POST', body: { trackIds: ids } });
    expect(res.body.tracks.map((t: any) => t.id).sort()).toEqual([...ids].sort());
    for (const id of ids) await vi.waitFor(async () => expect((await call(`/api/tracks/${id}`)).body).toMatchObject({ downloadStatus: 'ready', error: null }));
  });

  it('lista primeiro a playlist tocada por último', async () => {
    const a = (await call('/api/playlists', { method: 'POST', body: { name: 'A' } })).body;
    const b = (await call('/api/playlists', { method: 'POST', body: { name: 'B' } })).body;
    const { db } = await import('../../../api/src/db');
    // Criadas no mesmo segundo: deixa a ordem de criação explícita.
    db.prepare("UPDATE playlists SET created_at = datetime('now', '-1 day')").run();
    const names = async () => ((await call('/api/playlists')).body as any[]).map((p) => p.name);
    expect(await names()).toEqual(['B', 'A', 'Rock 80']);
    expect((await call(`/api/playlists/${a.id}/played`, { method: 'POST' })).status).toBe(204);
    expect((await names())[0]).toBe('A');
    expect((await call('/api/playlists/9999/played', { method: 'POST' })).status).toBe(404);
    for (const p of [a, b]) await call(`/api/playlists/${p.id}`, { method: 'DELETE' });
  });

  it('grava o banco no arquivo do app e recarrega', async () => {
    const { flushAll } = await import('./persist');
    await flushAll();
    const saved = files.get('/app/files/vitrola/vitrola.db');
    expect(saved && saved.length).toBeGreaterThan(100);

    const initSqlJs = (await import('sql.js')).default;
    const SQL = await initSqlJs();
    const copy = new SQL.Database(Uint8Array.from(atob(saved!), (c) => c.charCodeAt(0)));
    expect(copy.exec('SELECT title FROM tracks ORDER BY id')[0].values).toEqual([['Faixa #1'], ['Hit']]);
    expect(copy.exec('SELECT value FROM settings WHERE key = ?', ['crossfadeSeconds'])[0].values).toEqual([['5']]);
  });

  it('remove a faixa e o arquivo', async () => {
    const track = (await call('/api/library')).body.tracks[0];
    expect((await call(`/api/tracks/${track.id}`, { method: 'DELETE' })).status).toBe(204);
    expect(files.has('/app/files/vitrola/media/Banda - Disco - Faixa #1.mp3')).toBe(false);
  });

  it('apaga a biblioteca inteira só com confirmação (POST /api/library/wipe)', async () => {
    expect((await call('/api/library/wipe', { method: 'POST', body: {} })).status).toBe(400);
    const before = (await call('/api/library')).body.tracks as any[];
    expect(before.length).toBeGreaterThan(0);

    const wiped = await call('/api/library/wipe', { method: 'POST', body: { confirm: true } });
    expect(wiped.status).toBe(200);
    expect(wiped.body).toEqual({ playlists: 1, tracks: before.length });
    expect((await call('/api/library')).body).toEqual({ albums: [], tracks: [] });
    expect((await call('/api/playlists')).body).toEqual([]);
    expect([...files.keys()].filter((f) => f.startsWith('/app/files/vitrola/media/'))).toEqual([]);
  });

  it('apagar tudo com um download em andamento não deixa arquivo órfão', async () => {
    let release!: () => void;
    holdDownload = new Promise<void>((r) => (release = r));
    const callsBefore = exec.mock.calls.length;
    try {
      const imported = await call('/api/import/album', { method: 'POST', body: { catalogId: '10' } });
      expect(imported.status).toBeLessThan(300);
      // Espera o downloader chegar ao yt-dlp (preso na promessa) antes de apagar.
      await vi.waitFor(() => expect(exec.mock.calls.slice(callsBefore).some(([a]) => a.cmd === 'yt-dlp' && !a.args.includes('-g') && a.args[0] !== '--version')).toBe(true));

      const wiped = await call('/api/library/wipe', { method: 'POST', body: { confirm: true } });
      expect(wiped.status).toBe(200);
    } finally {
      release();
      holdDownload = null;
    }
    // Deixa o download terminar e descartar o arquivo.
    await new Promise((r) => setTimeout(r, 200));
    expect((await call('/api/library')).body).toEqual({ albums: [], tracks: [] });
    expect([...files.keys()].filter((f) => f.startsWith('/app/files/vitrola/media/'))).toEqual([]);
  });

  it('sorteia 5 sugestões do gênero da playlist e traz outras sem repetir', async () => {
    const repo = await import('../../../api/src/repo');
    const { db } = await import('../../../api/src/db');
    const artistId = repo.upsertArtist('catalog:artist:900', 'Sugestões', null);
    const genreId = repo.upsertGenre('Jazz');
    const albumId = repo.upsertAlbum('catalog:album:900', { title: 'Jazz', artistId, genreId, releaseYear: null, coverUrl: null });
    const ids = Array.from({ length: 8 }, (_, i) =>
      repo.upsertTrack(`catalog:track:90${i}`, { title: `Jazz ${i}`, albumId, artistId, durationSeconds: 100, trackNumber: i + 1 }));
    db.prepare(`UPDATE tracks SET download_status = 'ready' WHERE id IN (${ids.join(',')})`).run();
    const playlist = (await call('/api/playlists', { method: 'POST', body: { name: 'Jazz' } })).body;
    repo.addTracks(playlist.id, [ids[0]]);

    const first = (await call(`/api/playlists/${playlist.id}/suggestions`)).body;
    expect(first.available).toBe(7);
    expect(first.tracks).toHaveLength(5);
    const firstIds = first.tracks.map((t: any) => t.id);
    expect(firstIds).not.toContain(ids[0]);

    const more = (await call(`/api/playlists/${playlist.id}/suggestions?exclude=${firstIds.join(',')}`)).body;
    expect(more.tracks).toHaveLength(2);
    expect(more.tracks.some((t: any) => firstIds.includes(t.id))).toBe(false);

    // Já mostrou todas: recomeça o sorteio em vez de ficar vazio.
    const all = [...firstIds, ...more.tracks.map((t: any) => t.id)];
    const again = (await call(`/api/playlists/${playlist.id}/suggestions?exclude=${all.join(',')}`)).body;
    expect(again.tracks.length).toBeGreaterThan(0);
  });

  it('exporta as playlists e importa em outro aparelho, que baixa as faixas', async () => {
    const file = (await call('/api/playlists/export')).body;
    expect(file).toMatchObject({ format: 'vitrola-playlists', version: 1 });
    const jazz = file.playlists.find((p: any) => p.name === 'Jazz');
    expect(jazz.uid).toMatch(/^[0-9a-f-]{36}$/);
    expect(jazz.tracks).toEqual([{
      extId: 'catalog:track:900',
      title: 'Jazz 0',
      durationSeconds: 100,
      artist: { extId: 'catalog:artist:900', name: 'Sugestões' },
      album: { extId: 'catalog:album:900', title: 'Jazz', coverUrl: null },
    }]);

    // "Outro aparelho": biblioteca vazia.
    await call('/api/library/wipe', { method: 'POST', body: { confirm: true } });
    const imported = await call('/api/playlists/import', { method: 'POST', body: file });
    expect(imported.status).toBe(200);
    expect(imported.body).toMatchObject({ created: file.playlists.length, updated: 0, unchanged: 0, queued: 1, skipped: 0 });

    const list = (await call('/api/playlists')).body;
    const local = list.find((p: any) => p.name === 'Jazz');
    const detail = (await call(`/api/playlists/${local.id}`)).body;
    expect(detail.entries.map((e: any) => e.track.title)).toEqual(['Jazz 0']);
    // A faixa entrou na fila e o yt-dlp (simulado) a baixa.
    await vi.waitFor(async () => {
      const t = (await call(`/api/playlists/${local.id}`)).body.entries[0].track;
      expect(t.downloadStatus).toBe('ready');
    });
    // O uid é o mesmo do arquivo: exportar de novo dá a mesma playlist.
    const again = (await call('/api/playlists/export')).body.playlists.find((p: any) => p.name === 'Jazz');
    expect(again).toMatchObject({ uid: jazz.uid, updatedAt: jazz.updatedAt });

    // Importar o mesmo arquivo de novo não muda nada.
    expect((await call('/api/playlists/import', { method: 'POST', body: file })).body)
      .toMatchObject({ created: 0, updated: 0, unchanged: file.playlists.length });

    // Versão mais nova no arquivo (editada no outro aparelho): substitui a local.
    const newer = { ...file, playlists: [{ ...jazz, name: 'Jazz novo', updatedAt: new Date(Date.now() + 60_000).toISOString() }] };
    expect((await call('/api/playlists/import', { method: 'POST', body: newer })).body).toMatchObject({ updated: 1 });
    expect((await call(`/api/playlists/${local.id}`)).body.name).toBe('Jazz novo');

    expect((await call('/api/playlists/import', { method: 'POST', body: { playlists: [] } })).status).toBe(400);
  });

  it('leva a exclusão de playlist para o outro aparelho sem trazê-la de volta', async () => {
    const created = (await call('/api/playlists', { method: 'POST', body: { name: 'Some' } })).body;
    const before = (await call('/api/playlists/export')).body; // cópia do "outro aparelho", com a playlist
    const some = before.playlists.find((p: any) => p.name === 'Some');
    expect(before.deletedPlaylists.some((d: any) => d.uid === some.uid)).toBe(false);

    await call(`/api/playlists/${created.id}`, { method: 'DELETE' });
    const after = (await call('/api/playlists/export')).body;
    expect(after.playlists.some((p: any) => p.uid === some.uid)).toBe(false);
    const tombstone = after.deletedPlaylists.find((d: any) => d.uid === some.uid);
    expect(Date.parse(tombstone.deletedAt)).toBeGreaterThanOrEqual(Date.parse(some.updatedAt));

    // A cópia antiga do outro aparelho não traz a playlist de volta.
    expect((await call('/api/playlists/import', { method: 'POST', body: before })).body).toMatchObject({ created: 0 });
    expect((await call('/api/playlists')).body.some((p: any) => p.name === 'Some')).toBe(false);

    // Se o outro aparelho alterou depois da exclusão, a playlist volta.
    const edited = { ...before, playlists: [{ ...some, name: 'Some editada', updatedAt: new Date(Date.now() + 60_000).toISOString() }] };
    expect((await call('/api/playlists/import', { method: 'POST', body: edited })).body).toMatchObject({ created: 1 });
    const back = (await call('/api/playlists')).body.find((p: any) => p.name === 'Some editada');
    expect(back).toBeTruthy();
    expect((await call('/api/playlists/export')).body.deletedPlaylists.some((d: any) => d.uid === some.uid)).toBe(false);

    // Excluída no outro aparelho depois: apaga aqui também.
    const later = new Date(Date.now() + 120_000).toISOString();
    const removal = { format: 'vitrola-playlists', version: 1, playlists: [], deletedPlaylists: [{ uid: some.uid, deletedAt: later }] };
    expect((await call('/api/playlists/import', { method: 'POST', body: removal })).body).toMatchObject({ deleted: 1 });
    expect((await call('/api/playlists')).body.some((p: any) => p.id === back.id)).toBe(false);

    // Exclusão mais antiga que a última alteração local não apaga.
    const kept = (await call('/api/playlists', { method: 'POST', body: { name: 'Fica' } })).body;
    const keptUid = (await call('/api/playlists/export')).body.playlists.find((p: any) => p.name === 'Fica').uid;
    const old = { ...removal, deletedPlaylists: [{ uid: keptUid, deletedAt: '2020-01-01T00:00:00Z' }] };
    expect((await call('/api/playlists/import', { method: 'POST', body: old })).body).toMatchObject({ deleted: 0 });
    expect((await call('/api/playlists')).body.some((p: any) => p.id === kept.id)).toBe(true);
  });
});
