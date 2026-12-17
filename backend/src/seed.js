// 数据库种子数据导入
//
// 用法：
//   node src/seed.js            # 首次初始化：按文件名顺序执行 db/seeds/*.sql
//   node src/seed.js --force    # 已有数据也尝试执行（重复数据会报错，谨慎使用）
//
// 设计：
//   - 种子文件按文件名排序执行（01_subjects → 01b_topics → 02_questions → ...），顺序即依赖顺序
//   - 整个导入在一个事务里完成，任一文件失败全部回滚，不会留下半套数据
//   - 默认幂等：subjects 表非空视为已初始化，直接跳过（避免重复插入题目/账号）
//
// 说明：schema 建表由 `npm run migrate`（或 docker 首次启动的 schema.sql）完成，
// 本脚本只负责灌数据。

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pool } from './config/database.js';

const seedsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../db/seeds');

export const listSeedFiles = async (dir = seedsDir) => {
  const names = await readdir(dir);
  return names.filter((name) => name.endsWith('.sql')).sort();
};

/**
 * 执行种子导入
 * @param {Object} [options]
 * @param {boolean} [options.force=false] - 已有数据也执行
 * @param {Object} [options.conn] - 可注入的连接（测试用），需提供 connect()
 * @param {Function} [options.log=console.log]
 * @returns {Promise<{skipped: boolean, files: string[]}>}
 */
export const runSeed = async ({ force = false, conn = pool, log = console.log } = {}) => {
  const files = await listSeedFiles();

  // 已初始化判断：subjects 是第一批种子，非空说明库里有数据
  const existing = await conn.query('SELECT COUNT(*)::int AS count FROM subjects');
  const count = Number(existing.rows[0]?.count) || 0;
  if (count > 0 && !force) {
    log(`[seed] subjects 已有 ${count} 条记录，视为已初始化，跳过（需要强制重跑请加 --force）`);
    return { skipped: true, files: [] };
  }

  const client = await conn.connect();
  const applied = [];
  try {
    await client.query('BEGIN');
    for (const name of files) {
      const sql = await readFile(path.join(seedsDir, name), 'utf8');
      try {
        await client.query(sql);
      } catch (error) {
        throw new Error(`种子文件执行失败: ${name}: ${error.message}`, { cause: error });
      }
      applied.push(name);
      log(`[seed] 已导入: ${name}`);
    }
    await client.query('COMMIT');
    log(`[seed] 完成，共导入 ${applied.length} 个种子文件`);
    return { skipped: false, files: applied };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  const force = process.argv.includes('--force');
  try {
    await runSeed({ force });
  } catch (error) {
    console.error('[seed] 失败:', error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
