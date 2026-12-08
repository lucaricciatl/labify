import Database from "better-sqlite3";
import path from "path";
import { defaultExperiments } from "../shared/default-experiments.js";

const dbPath = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "labify.db");
export const db = new Database(dbPath);
db.pragma("journal_mode = WAL");

// ─── Schema ────────────────────────────────────────────────────
const init = db.transaction(() => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      webpage TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS materials (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      supplier_id TEXT NOT NULL,
      link TEXT NOT NULL,
      price REAL NOT NULL DEFAULT 0,
      consumable INTEGER NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'unit',
      image TEXT,
      attachments_json TEXT DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS instruments (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      supplier_id TEXT NOT NULL,
      link TEXT NOT NULL,
      price REAL NOT NULL DEFAULT 0,
      quantity INTEGER NOT NULL DEFAULT 1,
      image TEXT,
      attachments_json TEXT DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS experiments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      design_id TEXT,
      starting_date TEXT NOT NULL,
      ending_date TEXT NOT NULL,
      materials_json TEXT DEFAULT '[]',
      instruments_json TEXT DEFAULT '[]',
      steps_json TEXT DEFAULT '[]',
      conclusion TEXT,
      doc_links_json TEXT DEFAULT '[]',
      attachments_json TEXT DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      material_code TEXT NOT NULL,
      supplier_id TEXT NOT NULL,
      quantity REAL NOT NULL DEFAULT 0,
      unit_price REAL NOT NULL DEFAULT 0,
      batch TEXT NOT NULL DEFAULT '',
      ordered_date TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS inventory (
      id TEXT PRIMARY KEY,
      material_code TEXT NOT NULL,
      supplier_id TEXT NOT NULL,
      quantity REAL NOT NULL DEFAULT 0,
      unit_price REAL NOT NULL DEFAULT 0,
      batch TEXT NOT NULL DEFAULT '',
      received_date TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT,
      verified INTEGER NOT NULL DEFAULT 0,
      verification_token TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS experiment_designs (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      objective TEXT,
      hypothesis TEXT,
      materials_json TEXT DEFAULT '[]',
      instruments_json TEXT DEFAULT '[]',
      steps_json TEXT DEFAULT '[]',
      conclusion TEXT,
      attachments_json TEXT DEFAULT '[]',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    INSERT OR IGNORE INTO meta (key, value) VALUES ('version', '0');
  `);

  // ─── Tombstones so deleted rows are not re-uploaded by stale browsers ──
  db.exec(`
    CREATE TABLE IF NOT EXISTS deletions (
      entity TEXT NOT NULL,
      id TEXT NOT NULL,
      deleted_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (entity, id)
    );
  `);

  // ─── Create triggers to bump version on every write ─
  const tables = ['suppliers', 'materials', 'instruments', 'experiments', 'orders', 'inventory', 'experiment_designs'];
  for (const table of tables) {
    const bumpSql = `
      CREATE TRIGGER IF NOT EXISTS ${table}_version_bump_insert AFTER INSERT ON ${table}
      BEGIN
        UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'version';
      END;
      CREATE TRIGGER IF NOT EXISTS ${table}_version_bump_update AFTER UPDATE ON ${table}
      BEGIN
        UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'version';
      END;
      CREATE TRIGGER IF NOT EXISTS ${table}_version_bump_delete AFTER DELETE ON ${table}
      BEGIN
        UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'version';
      END;
    `;
    db.exec(bumpSql);
  }

  // ─── Migration: add columns to experiments if they don't exist ─
  try { db.exec(`ALTER TABLE experiments ADD COLUMN design_id TEXT`); } catch {}
  try { db.exec(`ALTER TABLE experiments ADD COLUMN steps_json TEXT DEFAULT '[]'`); } catch {}
  try { db.exec(`ALTER TABLE experiments ADD COLUMN conclusion TEXT`); } catch {}

  // ─── Migration: drop experiment_id from experiment_designs ─────
  const designCols = db.prepare("PRAGMA table_info(experiment_designs)").all() as { name: string }[];
  const hasExpId = designCols.some((c) => c.name === "experiment_id");
  if (hasExpId) {
    db.exec(`
      CREATE TABLE _tmp_experiment_designs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        objective TEXT,
        hypothesis TEXT,
        materials_json TEXT DEFAULT '[]',
        instruments_json TEXT DEFAULT '[]',
        steps_json TEXT DEFAULT '[]',
        conclusion TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO _tmp_experiment_designs (id, name, objective, hypothesis, materials_json, instruments_json, steps_json, conclusion, created_at, updated_at)
      SELECT id, name, objective, hypothesis, materials_json, instruments_json, steps_json, conclusion, created_at, updated_at FROM experiment_designs;
      DROP TABLE experiment_designs;
      ALTER TABLE _tmp_experiment_designs RENAME TO experiment_designs;
    `);
  }

  // ─── Migration: add attachments_json to experiment_designs ──
  try { db.exec(`ALTER TABLE experiment_designs ADD COLUMN attachments_json TEXT DEFAULT '[]'`); } catch {}

  // ─── Migration: designs must always have an id ─────────────────
  // Rows restored without an id used to break the client's IndexedDB write
  // (keyPath "id"), which aborted the whole sync, experiments included.
  const orphanDesigns = db.prepare("SELECT rowid FROM experiment_designs WHERE id IS NULL OR trim(id) = ''").all() as { rowid: number }[];
  if (orphanDesigns.length > 0) {
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const fix = db.prepare("UPDATE experiment_designs SET id = ? WHERE rowid = ?");
    for (const row of orphanDesigns) {
      fix.run(`DES-LEGACY-${stamp}-${String(row.rowid).padStart(4, "0")}`, row.rowid);
    }
    console.log(`[DB] Assigned ids to ${orphanDesigns.length} design(s) that were missing one.`);
  }

  // ─── Seed the sample experiments once ──────────────────────────
  // A database that already contained materials/tools never received the
  // client's first-run demo experiments, so the Experiments tab stayed empty.
  const sampled = db.prepare("SELECT value FROM meta WHERE key = 'default_experiments_seeded'").get();
  if (!sampled) {
    const insert = db.prepare(`
      INSERT OR IGNORE INTO experiments
        (id, name, design_id, starting_date, ending_date, materials_json, instruments_json, steps_json, conclusion, doc_links_json, attachments_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const e of defaultExperiments) {
      insert.run(
        e.id,
        e.name,
        e.designId || null,
        e.startingDate,
        e.endingDate,
        JSON.stringify(e.materials ?? []),
        JSON.stringify(e.instruments ?? []),
        JSON.stringify(e.steps ?? []),
        null,
        JSON.stringify(e.docLinks ?? []),
        "[]"
      );
    }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('default_experiments_seeded', '1')").run();
    console.log(`[DB] Seeded ${defaultExperiments.length} sample experiments.`);
  }
});
init();

// ─── Helpers ───────────────────────────────────────────────────
export function json(val: unknown) {
  return JSON.stringify(val);
}

export function parseJson<T>(text: string | null): T {
  if (!text) return [] as unknown as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return [] as unknown as T;
  }
}
