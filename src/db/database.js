import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import * as sqlite from 'node:sqlite';
import { seed } from './seed.js';

export function openDatabase(filename, now = new Date()) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  // SQLite 在較新版本把同步類別改名為 Database，兩種 Node 版本都能啟動。
  const SQLiteDatabase = sqlite.Database ?? sqlite.DatabaseSync;
  const connection = new SQLiteDatabase(filename, { timeout: 5000 });
  connection.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');

  const db = {
    get(sql, ...params) {
      return connection.prepare(sql).get(...params);
    },
    all(sql, ...params) {
      return connection.prepare(sql).all(...params);
    },
    run(sql, ...params) {
      return connection.prepare(sql).run(...params);
    },
    transaction(work) {
      // 先取得寫鎖再檢查時段容量，避免另一個連線同時佔掉最後一個名額。
      connection.exec('BEGIN IMMEDIATE');
      try {
        const result = work();
        connection.exec('COMMIT');
        return result;
      } catch (error) {
        connection.exec('ROLLBACK');
        throw error;
      }
    },
    close() {
      connection.close();
    },
  };

  db.transaction(() => {
    const { user_version: version } = db.get('PRAGMA user_version');
    if (version === 0) {
      connection.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
      seed(db, now);
      connection.exec('PRAGMA user_version = 1');
    } else if (version !== 1) {
      throw new Error('資料庫版本與這份程式不相容。');
    }
  });
  return db;
}
