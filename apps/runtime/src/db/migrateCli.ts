import { loadConfig } from '../config.js';
import { openDatabase } from './database.js';
const cfg = loadConfig();
const db = openDatabase(cfg.dbPath);
console.log(`Database ready at ${cfg.dbPath}`);
console.log('Applied migrations:', (db.prepare('SELECT id, name, applied_at FROM schema_migrations ORDER BY id').all() as unknown[]).length);
db.close();
