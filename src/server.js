import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { openDatabase } from './db/database.js';
import { createApp } from './web/app.js';

// 預設只接受本機連線，執行者可以透過 .env 指定展示用的監聽位址與連接埠。
const host = process.env.MM_HOST || '127.0.0.1';
const port = Number(process.env.MM_PORT || 3100);
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('MM_PORT 必須是有效的連接埠。');

process.umask(0o077);
const filename = resolve(process.env.MM_DB_PATH || '.data/market.sqlite');
const db = openDatabase(filename);
const server = createServer(createApp(db));

server.on('error', (error) => {
  console.error('無法啟動菜市長 Demo', error.code);
  db.close();
  process.exitCode = 1;
});
server.listen(port, host, () => console.log('菜市長 Demo http://' + host + ':' + port + '/demo/line'));

function stop() {
  server.close(() => db.close());
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
