import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export type DB = Database.Database;

/**
 * Migraciones en orden. Cada una se aplica una sola vez (PRAGMA user_version).
 * Para añadir módulos (inventario, proveedores, pedidos...) se añade una entrada nueva al final.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE ingredients (
    id                INTEGER PRIMARY KEY,
    name              TEXT NOT NULL COLLATE NOCASE UNIQUE,
    category          TEXT NOT NULL DEFAULT '',
    pack_quantity     REAL NOT NULL CHECK (pack_quantity > 0),
    pack_unit         TEXT NOT NULL CHECK (pack_unit IN ('g','kg','ml','l','ud')),
    pack_price        REAL NOT NULL CHECK (pack_price >= 0),
    loss_cleaning     REAL NOT NULL DEFAULT 0 CHECK (loss_cleaning >= 0 AND loss_cleaning < 100),
    loss_peeling      REAL NOT NULL DEFAULT 0 CHECK (loss_peeling >= 0 AND loss_peeling < 100),
    loss_cooking      REAL NOT NULL DEFAULT 0 CHECK (loss_cooking >= 0 AND loss_cooking < 100),
    loss_preparation  REAL NOT NULL DEFAULT 0 CHECK (loss_preparation >= 0 AND loss_preparation < 100),
    notes             TEXT NOT NULL DEFAULT '',
    created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  -- Historial de precios de compra: una fila por cada cambio de precio o de formato.
  CREATE TABLE ingredient_price_history (
    id             INTEGER PRIMARY KEY,
    ingredient_id  INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
    pack_quantity  REAL NOT NULL,
    pack_unit      TEXT NOT NULL,
    pack_price     REAL NOT NULL,
    price_per_base REAL NOT NULL,
    valid_from     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX idx_price_history_ingredient ON ingredient_price_history(ingredient_id, valid_from);

  CREATE TABLE recipes (
    id              INTEGER PRIMARY KEY,
    name            TEXT NOT NULL COLLATE NOCASE UNIQUE,
    kind            TEXT NOT NULL CHECK (kind IN ('plato','elaboracion')),
    category        TEXT NOT NULL DEFAULT '',
    yield_quantity  REAL NOT NULL CHECK (yield_quantity > 0),
    yield_unit      TEXT NOT NULL CHECK (yield_unit IN ('g','kg','ml','l','ud')),
    portions        REAL NOT NULL CHECK (portions > 0),
    sale_price      REAL CHECK (sale_price IS NULL OR sale_price >= 0),
    vat_rate        REAL NOT NULL CHECK (vat_rate >= 0),
    notes           TEXT NOT NULL DEFAULT '',
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  -- Cada línea apunta a un ingrediente O a otra receta (subreceta), nunca a ambos.
  CREATE TABLE recipe_lines (
    id                INTEGER PRIMARY KEY,
    recipe_id         INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    position          INTEGER NOT NULL,
    ingredient_id     INTEGER REFERENCES ingredients(id) ON DELETE RESTRICT,
    sub_recipe_id     INTEGER REFERENCES recipes(id) ON DELETE RESTRICT,
    quantity          REAL NOT NULL CHECK (quantity > 0),
    unit              TEXT NOT NULL CHECK (unit IN ('g','kg','ml','l','ud')),
    basis             TEXT NOT NULL CHECK (basis IN ('bruto','neto')),
    loss_cleaning     REAL,
    loss_peeling      REAL,
    loss_cooking      REAL,
    loss_preparation  REAL,
    CHECK ((ingredient_id IS NULL) <> (sub_recipe_id IS NULL)),
    CHECK (sub_recipe_id IS NULL OR sub_recipe_id <> recipe_id)
  );
  CREATE INDEX idx_recipe_lines_recipe ON recipe_lines(recipe_id);
  CREATE INDEX idx_recipe_lines_ingredient ON recipe_lines(ingredient_id);
  CREATE INDEX idx_recipe_lines_sub ON recipe_lines(sub_recipe_id);

  -- Historial de costes de cada receta: se guarda una foto cada vez que el coste cambia.
  CREATE TABLE recipe_cost_snapshots (
    id                INTEGER PRIMARY KEY,
    recipe_id         INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    total_cost        REAL NOT NULL,
    cost_per_portion  REAL NOT NULL,
    sale_price        REAL,
    food_cost_pct     REAL,
    reason            TEXT NOT NULL,
    created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX idx_snapshots_recipe ON recipe_cost_snapshots(recipe_id, created_at);

  INSERT INTO settings (key, value) VALUES
    ('currency', 'EUR'),
    ('locale', 'es-ES'),
    ('defaultVatRate', '12'),
    ('targetFoodCostPct', '30');
  `,
];

export function openDatabase(file: string): DB {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

function migrate(db: DB): void {
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]!);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}
