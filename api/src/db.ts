import Database from 'better-sqlite3';
import { config } from './config.js';

export const db = new Database(config.dbFile);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function hasColumn(table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return cols.some((c) => c.name === column);
}

db.exec(`
CREATE TABLE IF NOT EXISTS artists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ext_id TEXT UNIQUE,
  name TEXT NOT NULL,
  image_url TEXT
);

CREATE TABLE IF NOT EXISTS genres (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS albums (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ext_id TEXT UNIQUE,
  title TEXT NOT NULL,
  artist_id INTEGER NOT NULL REFERENCES artists(id),
  genre_id INTEGER REFERENCES genres(id),
  release_year INTEGER,
  cover_url TEXT
);

CREATE TABLE IF NOT EXISTS tracks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ext_id TEXT UNIQUE,
  title TEXT NOT NULL,
  album_id INTEGER NOT NULL REFERENCES albums(id),
  artist_id INTEGER NOT NULL REFERENCES artists(id),
  duration_seconds INTEGER,
  track_number INTEGER,
  file_path TEXT,
  bitrate_kbps INTEGER,
  download_status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS playlists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS playlist_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  position INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_entries_playlist ON playlist_entries(playlist_id, position);

CREATE TABLE IF NOT EXISTS plays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  track_id INTEGER REFERENCES tracks(id) ON DELETE SET NULL,
  track_title TEXT NOT NULL,
  artist_name TEXT,
  album_title TEXT,
  genre_name TEXT,
  played_seconds INTEGER NOT NULL DEFAULT 0,
  duration_seconds INTEGER,
  skipped INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_plays_created_at ON plays(created_at);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Cópia da lista de faixas do catálogo externo de cada álbum (salva na importação). A tela
-- do álbum usa esta cópia em vez de consultar o catálogo pela rede a cada abertura.
-- Playlists excluídas (pelo uid), para o arquivo de playlists e a sincronização levarem a
-- exclusão aos outros aparelhos: sem isso, a cópia do outro aparelho traria a playlist de volta.
CREATE TABLE IF NOT EXISTS deleted_playlists (
  uid TEXT PRIMARY KEY,
  deleted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS album_catalog (
  album_id INTEGER PRIMARY KEY REFERENCES albums(id) ON DELETE CASCADE,
  tracks_json TEXT NOT NULL,
  fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// Migrations de colunas: rodam depois do CREATE TABLE para funcionar também em banco novo.
if (!hasColumn('albums', 'genre_id')) {
  db.exec(`ALTER TABLE albums ADD COLUMN genre_id INTEGER REFERENCES genres(id)`);
}

if (!hasColumn('tracks', 'bitrate_kbps')) {
  db.exec(`ALTER TABLE tracks ADD COLUMN bitrate_kbps INTEGER`);
}

if (!hasColumn('tracks', 'last_played_at')) {
  db.exec(`ALTER TABLE tracks ADD COLUMN last_played_at TEXT`);
}

// Vídeo do YouTube encontrado para a faixa: as novas tentativas não repetem a busca.
if (!hasColumn('tracks', 'source_video_id')) {
  db.exec(`ALTER TABLE tracks ADD COLUMN source_video_id TEXT`);
}

// Loudness integrada (LUFS) medida pelo ffmpeg, usada na normalização de volume do player.
if (!hasColumn('tracks', 'loudness_lufs')) {
  db.exec(`ALTER TABLE tracks ADD COLUMN loudness_lufs REAL`);
}

// Playlist importada do catálogo externo (catalog:playlist:<id>): reimportar atualiza a mesma.
if (!hasColumn('playlists', 'ext_id')) {
  db.exec(`ALTER TABLE playlists ADD COLUMN ext_id TEXT`);
}
// Última vez que a playlist foi tocada: a Início lista as tocadas por último primeiro.
if (!hasColumn('playlists', 'last_played_at')) {
  db.exec(`ALTER TABLE playlists ADD COLUMN last_played_at TEXT`);
}
db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_playlists_ext_id ON playlists(ext_id) WHERE ext_id IS NOT NULL`);

// Identificador da playlist que vale em qualquer aparelho (o id local muda de um banco para
// outro): usado no arquivo de playlists (exportar/importar) e na sincronização.
if (!hasColumn('playlists', 'uid')) {
  db.exec(`ALTER TABLE playlists ADD COLUMN uid TEXT`);
}
{
  const missing = db.prepare('SELECT id FROM playlists WHERE uid IS NULL').all() as { id: number }[];
  const setUid = db.prepare('UPDATE playlists SET uid = ? WHERE id = ?');
  for (const { id } of missing) setUid.run(crypto.randomUUID(), id);
}
db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_playlists_uid ON playlists(uid) WHERE uid IS NOT NULL`);

// Migra prefixos de catálogo usados por versões anteriores.
const LEGACY_CATALOG_PREFIX = 'deezer:';
for (const table of ['artists', 'albums', 'tracks']) {
  db.prepare(
    `UPDATE OR IGNORE ${table} SET ext_id = 'catalog:' || substr(ext_id, ?) WHERE ext_id LIKE ?`,
  ).run(LEGACY_CATALOG_PREFIX.length + 1, `${LEGACY_CATALOG_PREFIX}%`);
}
