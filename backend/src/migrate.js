import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './config/database.js';

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../db/migrations');
const requested = process.argv.slice(2);
const available = (await readdir(migrationsDir))
  .filter((name) => /^\d+_.+\.sql$/.test(name))
  .sort();

if (requested.length === 0 && available.length === 0) {
  throw new Error('没有找到数据库迁移文件');
}

const selected = requested.length > 0
  ? requested.map((name) => {
    if (!available.includes(name)) throw new Error(`迁移文件不存在: ${name}`);
    return name;
  })
  : available;

const client = await pool.connect();
try {
  await client.query('SELECT pg_advisory_lock(742019631)');
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name VARCHAR(255) PRIMARY KEY,
      checksum VARCHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  for (const name of selected) {
    const sql = await readFile(path.join(migrationsDir, name), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const existing = await client.query('SELECT checksum FROM schema_migrations WHERE name = $1', [name]);
    if (existing.rowCount > 0) {
      if (existing.rows[0].checksum !== checksum) {
        throw new Error(`已应用的迁移内容发生变化: ${name}`);
      }
      console.log(`[migrate] 跳过已应用迁移: ${name}`);
      continue;
    }

    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [name, checksum]);
      await client.query('COMMIT');
      console.log(`[migrate] 已应用: ${name}`);
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`迁移失败: ${name}: ${error.message}`, { cause: error });
    }
  }
} finally {
  await client.query('SELECT pg_advisory_unlock(742019631)');
  client.release();
  await pool.end();
}
