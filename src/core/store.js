import Database from 'better-sqlite3';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { ensureDir } from '../utils/paths.js';
import { logger } from '../utils/logger.js';

export class StateStore {
  constructor(cwd) {
    this.cwd = cwd || process.cwd();
    this.dbPath = resolve(this.cwd, '.scribedeploy', 'state.db');
    this.db = null;
  }

  open() {
    ensureDir(resolve(this.cwd, '.scribedeploy'));
    this.db = new Database(this.dbPath);
    this.db.pragma('journal_mode = WAL');
    this._initSchema();
    return this;
  }

  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  _initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS build_cache (
        file_path TEXT PRIMARY KEY,
        sha256 TEXT NOT NULL,
        last_built_at INTEGER NOT NULL,
        dependencies TEXT DEFAULT '[]'
      );
      CREATE TABLE IF NOT EXISTS deployments (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        deploy_url TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL,
        rollback_to_id TEXT,
        metadata TEXT DEFAULT '{}'
      );
      CREATE TABLE IF NOT EXISTS config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_deployments_created_at ON deployments(created_at DESC);
    `);
  }

  getCachedHash(filePath) {
    const row = this.db.prepare('SELECT sha256 FROM build_cache WHERE file_path = ?').get(filePath);
    return row ? row.sha256 : null;
  }

  setCachedHash(filePath, hash, dependencies = []) {
    const now = Date.now();
    this.db.prepare(`
      INSERT INTO build_cache (file_path, sha256, last_built_at, dependencies)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(file_path) DO UPDATE SET
        sha256 = excluded.sha256,
        last_built_at = excluded.last_built_at,
        dependencies = excluded.dependencies
    `).run(filePath, hash, now, JSON.stringify(dependencies));
  }

  removeFromCache(filePath) {
    this.db.prepare('DELETE FROM build_cache WHERE file_path = ?').run(filePath);
  }

  getAllCached() {
    return this.db.prepare('SELECT * FROM build_cache').all();
  }

  addDeployment(id, provider, deployUrl, metadata = {}) {
    const now = Date.now();
    this.db.prepare(`
      INSERT INTO deployments (id, provider, deploy_url, status, created_at, metadata)
      VALUES (?, ?, ?, 'success', ?, ?)
    `).run(id, provider, deployUrl, now, JSON.stringify(metadata));
  }

  getDeployments(limit = 20) {
    return this.db.prepare('SELECT * FROM deployments ORDER BY created_at DESC LIMIT ?').all(limit);
  }

  getDeployment(id) {
    return this.db.prepare('SELECT * FROM deployments WHERE id = ?').get(id);
  }

  getLatestDeployment(provider) {
    if (provider) {
      return this.db.prepare('SELECT * FROM deployments WHERE provider = ? AND status = ? ORDER BY created_at DESC LIMIT 1').get(provider, 'success');
    }
    return this.db.prepare('SELECT * FROM deployments WHERE status = ? ORDER BY created_at DESC LIMIT 1').get('success');
  }

  updateDeploymentStatus(id, status, rollbackToId = null) {
    if (rollbackToId) {
      this.db.prepare('UPDATE deployments SET status = ?, rollback_to_id = ? WHERE id = ?').run(status, rollbackToId, id);
    } else {
      this.db.prepare('UPDATE deployments SET status = ? WHERE id = ?').run(status, id);
    }
  }

  getConfig(key) {
    const row = this.db.prepare('SELECT value FROM config WHERE key = ?').get(key);
    return row ? row.value : null;
  }

  setConfig(key, value) {
    this.db.prepare(`
      INSERT INTO config (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(key, value);
  }
}
