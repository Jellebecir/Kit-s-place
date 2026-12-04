PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS entries (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('recipe', 'book', 'blog')),
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    content TEXT NOT NULL DEFAULT '',
    category TEXT,
    minutes INTEGER CHECK (minutes > 0),
    author TEXT,
    series TEXT,
    stars INTEGER CHECK (typeof(stars) = 'integer' AND stars BETWEEN 1 AND 5 OR stars IS NULL),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    published_at TEXT DEFAULT NULL,
    CHECK (kind = 'book' OR (author IS NULL AND series IS NULL AND stars IS NULL)),
    CHECK (kind = 'recipe' OR minutes IS NULL)
);

CREATE INDEX IF NOT EXISTS entries_by_collection ON entries (kind, published_at DESC);

CREATE TABLE IF NOT EXISTS recipe_lines (
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('ingredient', 'step')),
    position INTEGER NOT NULL CHECK (position >= 0),
    text TEXT NOT NULL CHECK (length(trim(text)) > 0),
    PRIMARY KEY (entry_id, kind, position)
);

CREATE TABLE IF NOT EXISTS recipe_details (
    entry_id TEXT PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
    servings INTEGER CHECK (servings BETWEEN 1 AND 1000),
    ingredients_json TEXT NOT NULL,
    requirements_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS book_series (
    name_key TEXT PRIMARY KEY,
    name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS photos (
    id TEXT PRIMARY KEY NOT NULL,
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    storage_key TEXT UNIQUE NOT NULL,
    alt_text TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL CHECK (position >= 0),
    UNIQUE (entry_id, position)
);

CREATE TABLE IF NOT EXISTS photo_files (
    photo_id TEXT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
    mime_type TEXT NOT NULL,
    data BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS owner (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    salt BLOB NOT NULL,
    digest BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash BLOB PRIMARY KEY,
    expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    count INTEGER NOT NULL,
    window_start INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE VIEW IF NOT EXISTS public_entries AS
    SELECT * FROM entries WHERE published_at IS NOT NULL;

CREATE VIEW IF NOT EXISTS public_photos AS
    SELECT photos.* FROM photos
    JOIN public_entries ON public_entries.id = photos.entry_id;
