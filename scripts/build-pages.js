import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const destination = new URL('dist/pages/', root);
// 只複製網站執行需要的檔案，GitHub Pages 的輸出不包含本機 SQLite、設定、研究或測試資料。
const files = [
  'public/brand/logo.png',
  'public/brand/market-mayor.png',
  'public/brand/stamp.png',
  'public/styles.css',
  'public/weights.js',
  'public/interactions.js',
  'src/db/seed.js',
  'src/domain/assistant.js',
  'src/domain/catalog.js',
  'src/domain/common.js',
  'src/domain/drafts.js',
  'src/domain/reservations.js',
  'src/web/citizen.js',
  'src/web/html.js',
  'src/web/line.js',
  'src/web/vendor.js',
  'src/pages/demo.js',
  'src/pages/index.js',
  'src/pages/routes.js',
  'src/pages/storage.js',
];

// 僅重建產物目錄。原始檔與本機資料庫都留在原位。
await rm(destination, { recursive: true, force: true });
await mkdir(destination, { recursive: true });
for (const file of files) {
  const target = new URL(file, destination);
  await mkdir(new URL('.', target), { recursive: true });
  await copyFile(new URL(file, root), target);
}
// 根目錄與 Actions 產物共用首頁，讓兩種 Pages 發佈方式都能載入同一套介面。
await copyFile(new URL('index.html', root), new URL('index.html', destination));
await writeFile(new URL('.nojekyll', destination), '');
console.log('GitHub Pages 產物已建立於 dist/pages/');
